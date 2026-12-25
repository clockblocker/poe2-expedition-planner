import { Clock, Effect, FileSystem, Schema as S } from "effect";
import type { Chest, Drop, Frame, Point } from "../contracts/frame";
import { key, type Prices } from "./prices";

export const ChestDrop = S.Struct({
  name: S.String,
  count: S.Int.check(S.isGreaterThan(0)),
});
export type ChestDrop = typeof ChestDrop.Type;

export const ChestSample = S.Struct({
  at: S.Finite,
  league: S.String,
  level: S.Int,
  kind: S.String,
  drops: S.Array(ChestDrop),
});
export type ChestSample = typeof ChestSample.Type;

const ChestLog = S.fromJsonString(
  S.Struct({
    version: S.Literal(1),
    samples: S.Array(ChestSample),
  }),
  { space: 2 },
);

export interface RareChestStats {
  readonly samples: number;
  readonly minSamples: number;
  readonly ready: boolean;
  readonly ex: number;
}

const file = "chest-samples.json";
const settleMs = 2500;
const minFlushMs = 1000;
const dropRadiusSq = 26 ** 2;
const conflictRadiusSq = 32 ** 2;
const nonBasicCurrency =
  /essence|catalyst|omen|distilled|splinter|fossil|resonator|oil|scarab|artifact/i;

const distSq = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export function isRareCurrencyChest(chest: Pick<Chest, "kind" | "rarity">) {
  return chest.rarity === 2 && chest.kind.toLowerCase().includes("currency");
}

export function isTrackedCurrency(name: string, currencyPrices: Prices) {
  const normalized = key(name);
  if (!normalized) return false;
  if (Object.keys(currencyPrices).length > 0)
    return normalized in currencyPrices;
  return !nonBasicCurrency.test(normalized);
}

export function sampleEx(sample: ChestSample, currencyPrices: Prices) {
  let total = 0;
  for (const drop of sample.drops) {
    const unit = currencyPrices[key(drop.name)] ?? 0;
    if (unit > 0) total += unit * drop.count;
  }
  return total;
}

export function rareChestStats(
  samples: readonly ChestSample[],
  currencyPrices: Prices,
  minSamples: number,
): RareChestStats {
  if (!samples.length) return { samples: 0, minSamples, ready: false, ex: 0 };
  let total = 0;
  for (const sample of samples) total += sampleEx(sample, currencyPrices);
  const ex = total / samples.length;
  return {
    samples: samples.length,
    minSamples,
    ready: samples.length >= minSamples && ex > 0,
    ex,
  };
}

type PendingOpen = {
  id: number;
  p: Point;
  kind: string;
  openedAt: number;
  league: string;
  level: number;
  ambiguous: boolean;
  drops: Map<string, number>;
};

type RecentOpen = {
  id: number;
  p: Point;
  openedAt: number;
};

function toSample(open: PendingOpen, at: number): ChestSample {
  const drops = [...open.drops.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) => ({ name, count }));
  return {
    at,
    league: open.league,
    level: open.level,
    kind: open.kind,
    drops,
  };
}

// Pure per-area state machine attributing newly dropped ground currency items
// to rare Expedition currency chests observed transitioning closed -> opened.
export function makeAreaChestTracker() {
  let area = "";
  const seenItems = new Set<number>();
  const chests = new Map<number, Chest>();
  const pending = new Map<number, PendingOpen>();
  let otherOpens: RecentOpen[] = [];

  function resetArea(nextArea: string, now: number) {
    const completed = flushPending(now, minFlushMs);
    area = nextArea;
    seenItems.clear();
    chests.clear();
    pending.clear();
    otherOpens = [];
    return completed;
  }

  function flushPending(now: number, minAge: number) {
    const completed: ChestSample[] = [];
    for (const [id, open] of pending) {
      if (now - open.openedAt < minAge) continue;
      pending.delete(id);
      if (!open.ambiguous) completed.push(toSample(open, now));
    }
    return completed;
  }

  function markConflicts(id: number, p: Point) {
    let conflicted = false;
    for (const open of pending.values()) {
      if (open.id === id) continue;
      if (distSq(open.p, p) <= conflictRadiusSq) {
        open.ambiguous = true;
        conflicted = true;
      }
    }
    for (const other of otherOpens) {
      if (other.id !== id && distSq(other.p, p) <= conflictRadiusSq)
        conflicted = true;
    }
    return conflicted;
  }

  function observeChests(frame: Frame, now: number) {
    otherOpens = otherOpens.filter((o) => now - o.openedAt <= settleMs);
    for (const chest of frame.chests) {
      const prev = chests.get(chest.id);
      if (prev && !prev.opened && chest.opened) {
        const conflicted = markConflicts(chest.id, chest.p);
        if (isRareCurrencyChest(chest)) {
          pending.set(chest.id, {
            id: chest.id,
            p: chest.p,
            kind: chest.kind,
            openedAt: now,
            league: frame.league,
            level: frame.level,
            ambiguous: conflicted,
            drops: new Map(),
          });
        } else {
          otherOpens.push({ id: chest.id, p: chest.p, openedAt: now });
        }
      }
      chests.set(chest.id, chest);
    }
  }

  function attributeDrop(drop: Drop, now: number) {
    let target: PendingOpen | undefined;
    let best = dropRadiusSq;
    for (const open of pending.values()) {
      if (now - open.openedAt > settleMs) continue;
      const d = distSq(open.p, drop.p);
      if (d <= best) {
        best = d;
        target = open;
      }
    }
    if (!target || target.ambiguous) return;
    for (const other of otherOpens) {
      if (now - other.openedAt <= settleMs && distSq(other.p, drop.p) < best)
        return;
    }
    target.drops.set(drop.name, (target.drops.get(drop.name) ?? 0) + drop.count);
  }

  function observeDrops(frame: Frame, now: number, currencyPrices: Prices) {
    for (const drop of frame.drops) {
      if (seenItems.has(drop.id)) continue;
      seenItems.add(drop.id);
      if (pending.size && isTrackedCurrency(drop.name, currencyPrices))
        attributeDrop(drop, now);
    }
  }

  function observe(frame: Frame, now: number, currencyPrices: Prices) {
    const id = frame.pid + ":" + frame.area;
    const completed = area !== id ? resetArea(id, now) : [];
    observeChests(frame, now);
    observeDrops(frame, now, currencyPrices);
    completed.push(...flushPending(now, settleMs));
    return completed;
  }

  return {
    observe,
    flush: (now: number) => flushPending(now, minFlushMs),
  };
}

const loadSamples = Effect.fn("loadChestSamples")(function* () {
  const fs = yield* FileSystem.FileSystem;
  if (!(yield* fs.exists(file))) return [] as ChestSample[];
  const log = yield* S.decodeEffect(ChestLog)(yield* fs.readFileString(file));
  return [...log.samples];
});

const saveSamples = Effect.fn("saveChestSamples")(function* (
  samples: readonly ChestSample[],
) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* S.encodeEffect(ChestLog)({ version: 1, samples });
  const tmp = yield* fs.makeTempFileScoped({
    directory: ".",
    prefix: "chest-samples-",
  });
  yield* fs.writeFileString(tmp, text);
  yield* fs.rename(tmp, file);
});

export const makeChestTracker = (demo: boolean) =>
  Effect.gen(function* () {
    const samples: ChestSample[] = demo
      ? []
      : yield* loadSamples().pipe(
          Effect.tapError((error) =>
            Effect.logWarning("Ignoring unreadable chest samples", error),
          ),
          Effect.orElseSucceed(() => [] as ChestSample[]),
        );
    const tracker = makeAreaChestTracker();
    let lastPrices: Prices = {};

    const record = Effect.fnUntraced(function* (
      completed: readonly ChestSample[],
      currencyPrices: Prices,
    ) {
      if (!completed.length) return;
      samples.push(...completed);
      yield* Effect.scoped(saveSamples(samples)).pipe(
        Effect.catch((error) =>
          Effect.logWarning("Cannot save chest samples", error),
        ),
      );
      for (const sample of completed) {
        const value = sampleEx(sample, currencyPrices);
        yield* Effect.logInfo(
          `Recorded rare currency chest #${samples.length} (${sample.drops.length} currency drops, ${value.toFixed(2)} ex)`,
        );
      }
    });

    if (!demo) {
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          yield* record(tracker.flush(now), lastPrices);
        }).pipe(Effect.ignore),
      );
    }

    const observe = Effect.fnUntraced(function* (
      frame: Frame,
      currencyPrices: Prices,
    ) {
      if (demo) return;
      lastPrices = currencyPrices;
      const now = yield* Clock.currentTimeMillis;
      yield* record(tracker.observe(frame, now, currencyPrices), currencyPrices);
    });

    const stats = (currencyPrices: Prices, minSamples: number): RareChestStats =>
      demo
        ? { samples: 0, minSamples, ready: false, ex: 0 }
        : rareChestStats(samples, currencyPrices, minSamples);

    return { observe, stats };
  });
