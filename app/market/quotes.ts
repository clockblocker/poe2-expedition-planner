import {
  Clock,
  Data,
  Effect,
  FiberHandle,
  FileSystem,
  Ref,
  Schema as S,
} from "effect";
import {
  Exchange,
  Stash,
  makeClient,
  type ExchangeOverview,
  type StashOverview,
} from "../../ninja/generated";
import { key, type Prices } from "./prices";

export interface Book {
  league: string;
  status: string;
  prices: Prices;
  currency: Prices;
}
const Price = S.Finite.check(S.isGreaterThanOrEqualTo(0));
class MissingExchangeRate extends Data.TaggedError("MissingExchangeRate")<{
  readonly primary: string;
}> {}

export const parsePrices = Effect.fn("parsePrices")(function* (
  overview: ExchangeOverview | StashOverview,
) {
  const { core } = overview;
  const rate = core.primary === "exalted" ? 1 : core.rates?.exalted;
  if (!rate || rate <= 0)
    return yield* new MissingExchangeRate({ primary: core.primary });
  const result: Prices = {};
  const add = (name: string | undefined, price: number | null) => {
    const value = (price ?? 0) * rate;
    if (name && value > 0 && Number.isFinite(value)) result[key(name)] = value;
  };
  if ("items" in overview) {
    const names = new Map(overview.items.map((item) => [item.id, item.name]));
    for (const line of overview.lines)
      add(names.get(line.id), line.primaryValue);
  } else {
    for (const line of overview.lines) add(line.name, line.primaryValue);
  }
  return result;
});

// Only request categories used by Expedition rewards.
const exchangeTypes = [
  Exchange.Currency,
  Exchange.Forgemarks,
  Exchange.Runes,
  Exchange.Fragments,
  Exchange.Expedition,
  Exchange.UncutGems,
  Exchange.LineageSupportGems,
];
const stashTypes = [
  Stash.UniqueWeapons,
  Stash.UniqueArmours,
  Stash.UniqueAccessories,
  Stash.UniqueFlasks,
  Stash.UniqueJewels,
  Stash.UniqueCharms,
];
const file = "prices-cache.json";
const refreshInterval = 15 * 60_000;
const retryInterval = 60_000;
const expireAfter = 60 * 60_000;
const Batch = S.Struct({
  fetched: S.Finite,
  prices: S.Record(S.String, Price),
});
type Batch = typeof Batch.Type;
const cache = S.fromJsonString(
  S.Struct({ league: S.String, categories: S.Record(S.String, Batch) }),
);
const emptyBook = (league: string, status: string): Book => ({
  league,
  status,
  prices: {},
  currency: {},
});

const cached = Effect.fn("cached")(function* (league: string) {
  const fs = yield* FileSystem.FileSystem;
  const batches = new Map<string, Batch>();
  if (!(yield* fs.exists(file))) return batches;
  const saved = yield* S.decodeEffect(cache)(yield* fs.readFileString(file));
  if (saved.league !== league) return batches;
  const now = yield* Clock.currentTimeMillis;
  for (const type of [...exchangeTypes, ...stashTypes]) {
    const batch = saved.categories[type];
    if (batch && batch.fetched <= now && now - batch.fetched < expireAfter)
      batches.set(type, batch);
  }
  return batches;
});

const save = Effect.fn("savePrices")(function* (
  league: string,
  batches: Map<string, Batch>,
) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* S.encodeEffect(cache)({
    league,
    categories: Object.fromEntries(batches),
  });
  const tmp = yield* fs.makeTempFileScoped({
    directory: ".",
    prefix: "prices-cache-",
  });
  yield* fs.writeFileString(tmp, text);
  yield* fs.rename(tmp, file);
});

function snapshot(
  league: string,
  batches: Map<string, Batch>,
  status: string,
): Book {
  // For duplicate item names, fresher quotes take precedence.
  const sorted = [...batches.values()].sort((a, b) => a.fetched - b.fetched);
  const prices: Prices = {};
  for (const batch of sorted) Object.assign(prices, batch.prices);
  if (sorted.length) prices["exalted orb"] = 1;
  const currencyBatch = batches.get(Exchange.Currency);
  const currency: Prices = currencyBatch
    ? { ...currencyBatch.prices, "exalted orb": 1 }
    : {};
  return { league, status, prices, currency };
}

const poll = Effect.fn("pollPrices")(function* (
  league: string,
  current: Ref.Ref<Book>,
) {
  const batches = yield* cached(league).pipe(
    Effect.tapError((error) =>
      Effect.logWarning("Ignoring unreadable price cache", error),
    ),
    Effect.orElseSucceed(() => new Map<string, Batch>()),
  );
  yield* Ref.set(
    current,
    snapshot(league, batches, batches.size ? "Cached" : "No prices"),
  );
  const client = yield* makeClient();
  const requests = [
    ...exchangeTypes.map((type) => ({
      type,
      request: client.exchange({ league, type }),
    })),
    ...stashTypes.map((type) => ({
      type,
      request: client.stash({ league, type }),
    })),
  ];
  const due = new Map<string, number>();
  for (const [type, batch] of batches)
    due.set(type, batch.fetched + refreshInterval);
  for (;;) {
    const now = yield* Clock.currentTimeMillis;
    const pending = requests.filter(({ type }) => (due.get(type) ?? 0) <= now);
    const results = yield* Effect.forEach(
      pending,
      ({ type, request }) =>
        Effect.flatMap(request, parsePrices).pipe(
          Effect.timeout("9 seconds"),
          Effect.tapError((error) =>
            Effect.logDebug("Price request failed", type, error),
          ),
          Effect.orElseSucceed(() => undefined),
        ),
      { concurrency: 3 },
    );
    const fetched = yield* Clock.currentTimeMillis;
    let changed = false;
    for (const [i, prices] of results.entries()) {
      const { type } = pending[i];
      due.set(type, fetched + (prices ? refreshInterval : retryInterval));
      if (prices) {
        batches.set(type, { fetched, prices });
        changed = true;
      }
    }
    const beforeExpiry = batches.size;
    for (const [type, batch] of batches) {
      if (fetched - batch.fetched >= expireAfter) batches.delete(type);
    }
    if (pending.length || batches.size !== beforeExpiry) {
      const fresh = [...batches.values()].filter(
        (b) => fetched - b.fetched < refreshInterval,
      );
      const status =
        fresh.length === requests.length
          ? "Live"
          : fresh.length
            ? "Partial"
            : batches.size
              ? "Offline / cached"
              : "Offline";
      yield* Ref.set(current, snapshot(league, batches, status));
    }
    if (changed)
      yield* Effect.scoped(save(league, batches)).pipe(
        Effect.catch((error) => Effect.logWarning("Cannot save prices", error)),
      );
    const wake = Math.min(
      ...due.values(),
      ...[...batches.values()].map((b) => b.fetched + expireAfter),
    );
    yield* Effect.sleep(Math.max(0, wake - (yield* Clock.currentTimeMillis)));
  }
});

export const makeMarket = Effect.gen(function* () {
  const current = yield* Ref.make(emptyBook("", "Waiting for league"));
  const watcher = yield* FiberHandle.make();
  const reset = FiberHandle.clear(watcher).pipe(
    Effect.andThen(Ref.set(current, emptyBook("", "Waiting for league"))),
  );
  const select = Effect.fn("selectMarket")(function* (
    league: string,
    online: boolean,
  ) {
    const book = yield* Ref.get(current);
    if (book.league === league && online === (book.status !== "Manual")) return;
    yield* FiberHandle.clear(watcher);
    const status = !online
      ? "Manual"
      : league
        ? "Loading"
        : "Waiting for league";
    yield* Ref.set(current, emptyBook(league, status));
    if (online && league)
      yield* FiberHandle.run(watcher, poll(league, current));
  });
  return { select, reset, read: Ref.get(current) };
});

export const demoBook: Book = {
  league: "Demo",
  status: "Sample prices",
  prices: { "perfect jeweller's orb": 222, "divine orb": 15 },
  currency: {
    "perfect jeweller's orb": 222,
    "divine orb": 15,
    "exalted orb": 1,
  },
};
