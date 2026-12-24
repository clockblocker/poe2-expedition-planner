import {
  Clock,
  Data,
  Effect,
  FiberHandle,
  FileSystem,
  Ref,
  Schedule,
  Schema as S,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { key, type Prices } from "./prices";

export interface Book {
  league: string;
  status: string;
  prices: Prices;
  fetched: number;
}
const Price = S.Finite.check(S.isGreaterThanOrEqualTo(0));
const Overview = S.Struct({
  core: S.Struct({
    primary: S.String,
    rates: S.optional(S.Record(S.String, S.Finite)),
  }),
  items: S.optional(
    S.NullOr(
      S.Array(S.Struct({ id: S.Union([S.String, S.Finite]), name: S.String })),
    ),
  ),
  lines: S.Array(
    S.Struct({
      id: S.optional(S.Union([S.String, S.Finite])),
      name: S.optional(S.NullOr(S.String)),
      primaryValue: S.optional(S.NullOr(S.Finite)),
    }),
  ),
});

class MissingExchangeRate extends Data.TaggedError("MissingExchangeRate")<{
  readonly primary: string;
}> {}

export const parsePrices = Effect.fn("parsePrices")(function* (input: unknown) {
  const { core, items, lines } = yield* S.decodeUnknownEffect(Overview)(input);
  const rate = core.primary === "exalted" ? 1 : core.rates?.exalted;
  if (!rate || rate <= 0)
    return yield* new MissingExchangeRate({ primary: core.primary });
  const names = new Map(items?.map((i) => [i.id, i.name]));
  const result: Prices = {};
  for (const line of lines) {
    const name = line.name || (line.id !== undefined && names.get(line.id));
    const value = (line.primaryValue ?? 0) * rate;
    if (name && value > 0 && Number.isFinite(value)) result[key(name)] = value;
  }
  return result;
});
const types = [
  "Currency",
  "Forgemarks",
  "Runes",
  "Fragments",
  "Expedition",
  "UncutGems",
  "LineageSupportGems",
  "UniqueWeapons",
  "UniqueArmours",
  "UniqueAccessories",
  "UniqueFlasks",
  "UniqueJewels",
  "UniqueCharms",
];
const file = "prices-cache.json";
const cache = S.fromJsonString(
  S.Struct({
    league: S.String,
    fetched: S.Finite,
    prices: S.Record(S.String, Price),
  }),
);
const emptyBook = (league: string, status: string): Book => ({
  league,
  status,
  prices: {},
  fetched: 0,
});
const cached = Effect.fn("cached")(function* (league: string) {
  const fs = yield* FileSystem.FileSystem;
  if (!(yield* fs.exists(file))) return emptyBook(league, "No prices");
  const book = yield* S.decodeEffect(cache)(yield* fs.readFileString(file));
  return book.league === league
    ? { ...book, status: "Cached" }
    : emptyBook(league, "No prices");
});

const save = Effect.fn("savePrices")(function* (book: Book) {
  const fs = yield* FileSystem.FileSystem;
  const text = yield* S.encodeEffect(cache)(book);
  const tmp = yield* fs.makeTempFileScoped({
    directory: ".",
    prefix: "prices-cache-",
  });
  yield* fs.writeFileString(tmp, text);
  yield* fs.rename(tmp, file);
});

const fetchPrices = Effect.fn("fetchPrices")(function* (
  league: string,
  type: string,
) {
  const endpoint = type.startsWith("Unique")
    ? "stash/current/item/overview"
    : "exchange/current/overview";
  const response = yield* HttpClient.get(
    "https://poe.ninja/poe2/api/economy/" + endpoint,
    {
      urlParams: { league, type },
    },
  ).pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
  return yield* parsePrices(yield* response.json);
});

const refresh = Effect.fn("refreshPrices")(function* (old: Book) {
  const batches = yield* Effect.forEach(
    types,
    (type) =>
      fetchPrices(old.league, type).pipe(
        Effect.timeout("9 seconds"),
        Effect.tapError((error) =>
          Effect.logDebug("Price request failed", type, error),
        ),
        Effect.orElseSucceed((): Prices => ({})),
      ),
    { concurrency: 3 },
  );
  const good = batches.filter((batch) => Object.keys(batch).length > 0);
  if (!good.length)
    return { ...old, status: old.fetched ? "Offline / cached" : "Offline" };
  const partial = good.length !== types.length;
  const prices: Prices = Object.assign({}, partial ? old.prices : {}, ...good, {
    "exalted orb": 1,
  });
  const book = {
    league: old.league,
    prices,
    fetched: yield* Clock.currentTimeMillis,
    status: partial ? "Partial" : "Live",
  };
  yield* Effect.scoped(save(book)).pipe(
    Effect.catch((error) => Effect.logWarning("Cannot save prices", error)),
  );
  return book;
});

const maxAge = 15 * 60 * 1000;
const cadence: Schedule.Schedule<number, number> = Schedule.forever;
const poll = Effect.fn("pollPrices")(function* (
  league: string,
  current: Ref.Ref<Book>,
) {
  const initial = yield* cached(league).pipe(
    Effect.tapError((error) =>
      Effect.logWarning("Ignoring unreadable price cache", error),
    ),
    Effect.orElseSucceed(() => emptyBook(league, "No prices")),
  );
  yield* Ref.set(current, initial);
  const age = (yield* Clock.currentTimeMillis) - initial.fetched;
  if (initial.fetched && age >= 0 && age < maxAge)
    yield* Effect.sleep(maxAge - age);
  const update = Ref.get(current).pipe(
    Effect.flatMap(refresh),
    Effect.tap((book) => Ref.set(current, book)),
    Effect.map((book) => (book.status.startsWith("Offline") ? 60_000 : maxAge)),
  );
  yield* Effect.repeat(
    update,
    Schedule.addDelay(cadence, ({ input }) => Effect.succeed(input)),
  );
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
  fetched: 0,
};
