import { expect, test } from "bun:test";
import { Effect, Layer, Logger } from "effect";
import { TestClock } from "effect/testing";
import { memoryFiles } from "../testing/files";
import { frame as base, p } from "../testing/fixture";
import {
  isRareCurrencyChest,
  makeAreaChestTracker,
  makeChestTracker,
  rareChestStats,
} from "./chests";

const prices = {
  "exalted orb": 1,
  "chaos orb": 12,
  "divine orb": 300,
};

const mkFrame = (
  overrides: Partial<typeof base> = {},
): typeof base => ({
  ...base,
  active: false,
  terrain: new Uint8Array(),
  pitch: 0,
  chests: [],
  drops: [],
  ...overrides,
});

test("attributes only fresh nearby currency drops to newly opened rare currency chests", () => {
  const tracker = makeAreaChestTracker();
  const rare = {
    id: 10,
    p: p(200, 200),
    kind: "Currency2Logbook",
    rarity: 2,
    opened: false,
  };
  const magic = {
    id: 11,
    p: p(300, 200),
    kind: "Currency1Logbook",
    rarity: 1,
    opened: false,
  };
  const alreadyOpen = {
    id: 12,
    p: p(400, 200),
    kind: "Currency2Logbook",
    rarity: 2,
    opened: true,
  };
  const preExisting = {
    id: 1,
    p: p(202, 200),
    name: "Divine Orb",
    count: 1,
  };

  // Initial observation: closed chests, an already-opened chest, and pre-existing loot.
  expect(
    tracker.observe(
      mkFrame({ chests: [rare, magic, alreadyOpen], drops: [preExisting] }),
      1000,
      prices,
    ),
  ).toEqual([]);

  // Open both the rare chest and the distant magic chest; drop mix of valid, far, and non-currency items.
  expect(
    tracker.observe(
      mkFrame({
        chests: [
          { ...rare, opened: true },
          { ...magic, opened: true },
          alreadyOpen,
        ],
        drops: [
          preExisting,
          { id: 2, p: p(205, 204), name: "Chaos Orb", count: 2 },
          { id: 3, p: p(208, 198), name: "Exalted Orb", count: 1 },
          { id: 4, p: p(210, 200), name: "Greater Rebirth Rune", count: 1 },
          { id: 5, p: p(250, 200), name: "Divine Orb", count: 1 },
          { id: 6, p: p(302, 200), name: "Chaos Orb", count: 3 },
        ],
      }),
      2000,
      prices,
    ),
  ).toEqual([]);

  // One more currency orb lands inside the settle window.
  expect(
    tracker.observe(
      mkFrame({
        chests: [{ ...rare, opened: true }],
        drops: [{ id: 7, p: p(203, 201), name: "Exalted Orb", count: 2 }],
      }),
      3000,
      prices,
    ),
  ).toEqual([]);

  // After 2500ms settle window, the rare chest sample finalizes with aggregated currency drops only.
  const settled = tracker.observe(
    mkFrame({ chests: [{ ...rare, opened: true }], drops: [] }),
    4500,
    prices,
  );
  expect(settled).toHaveLength(1);
  expect(settled[0].kind).toBe("Currency2Logbook");
  expect(settled[0].drops).toEqual([
    { name: "Chaos Orb", count: 2 },
    { name: "Exalted Orb", count: 3 },
  ]);
  expect(isRareCurrencyChest(rare)).toBe(true);
  expect(isRareCurrencyChest(magic)).toBe(false);
});

test("records empty rare currency chests and discards ambiguous overlapping opens", () => {
  const tracker = makeAreaChestTracker();
  const emptyChest = {
    id: 20,
    p: p(100, 100),
    kind: "Currency2Logbook",
    rarity: 2,
    opened: false,
  };
  const rareNear = {
    id: 21,
    p: p(200, 200),
    kind: "Currency2Logbook",
    rarity: 2,
    opened: false,
  };
  const magicNear = {
    id: 22,
    p: p(215, 200),
    kind: "Currency1Logbook",
    rarity: 1,
    opened: false,
  };

  tracker.observe(
    mkFrame({ chests: [emptyChest, rareNear, magicNear] }),
    1000,
    prices,
  );
  // Open emptyChest alone -> should record empty drops after settle window.
  tracker.observe(
    mkFrame({
      chests: [{ ...emptyChest, opened: true }, rareNear, magicNear],
    }),
    2000,
    prices,
  );
  const first = tracker.observe(
    mkFrame({
      chests: [{ ...emptyChest, opened: true }, rareNear, magicNear],
    }),
    4600,
    prices,
  );
  expect(first).toHaveLength(1);
  expect(first[0].drops).toEqual([]);

  // Open rareNear, then open magicNear right next to it -> ambiguous, must be discarded.
  tracker.observe(
    mkFrame({
      chests: [{ ...rareNear, opened: true }, magicNear],
      drops: [{ id: 100, p: p(205, 200), name: "Chaos Orb", count: 1 }],
    }),
    5000,
    prices,
  );
  tracker.observe(
    mkFrame({
      chests: [
        { ...rareNear, opened: true },
        { ...magicNear, opened: true },
      ],
    }),
    5500,
    prices,
  );
  expect(tracker.observe(mkFrame(), 9000, prices)).toEqual([]);
});

test("persists chest samples, reloads across runs, and re-prices live once threshold is reached", async () => {
  const files = new Map<string, string>();
  const layer = Layer.mergeAll(
    memoryFiles(files),
    TestClock.layer(),
    Logger.layer([]),
  );
  const chest = {
    id: 30,
    p: p(150, 150),
    kind: "Currency2Logbook",
    rarity: 2,
    opened: false,
  };

  await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(1000);
      const tracker = yield* makeChestTracker(false);
      yield* tracker.observe(mkFrame({ chests: [chest] }), prices);
      yield* TestClock.adjust("1 second");
      yield* tracker.observe(
        mkFrame({
          chests: [{ ...chest, opened: true }],
          drops: [{ id: 1, p: p(152, 150), name: "Chaos Orb", count: 1 }],
        }),
        prices,
      );
      yield* TestClock.adjust("3 seconds");
      yield* tracker.observe(mkFrame(), prices);
      expect(tracker.stats(prices, 2)).toEqual({
        samples: 1,
        minSamples: 2,
        ready: false,
        ex: 12,
      });
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
  expect(files.has("chest-samples.json")).toBe(true);

  // Reload in a fresh scope, record a second sample (0 drops), and verify live re-pricing.
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(10_000);
      const tracker = yield* makeChestTracker(false);
      const second = { ...chest, id: 31 };
      yield* tracker.observe(mkFrame({ area: 43, chests: [second] }), prices);
      yield* TestClock.adjust("1 second");
      yield* tracker.observe(
        mkFrame({ area: 43, chests: [{ ...second, opened: true }] }),
        prices,
      );
      // Area change after >= 1s flushes the settled sample.
      yield* TestClock.adjust("1200 millis");
      yield* tracker.observe(mkFrame({ area: 44 }), prices);

      expect(tracker.stats(prices, 2)).toEqual({
        samples: 2,
        minSamples: 2,
        ready: true,
        ex: 6,
      });
      // Re-pricing with updated market quotes updates EV immediately.
      expect(
        tracker.stats({ ...prices, "chaos orb": 20 }, 2),
      ).toEqual({
        samples: 2,
        minSamples: 2,
        ready: true,
        ex: 10,
      });
      expect(rareChestStats([], prices, 2).ready).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
