import { Effect, Schema as S } from "effect";
import type { Station } from "../build/wire";
import db from "../data/expedition2_recipes.json";
import { renameSync } from "node:fs";
export type Prices = Record<string, number>;
export interface Book {
  league: string;
  status: string;
  prices: Prices;
  fetched: number;
}
const Price = S.Number.check(S.isFinite(), S.isGreaterThanOrEqualTo(0));
const Overview = S.Struct({
  core: S.Struct({
    primary: S.String,
    rates: S.optional(S.Record(S.String, S.Number)),
  }),
  items: S.optional(
    S.NullOr(
      S.Array(S.Struct({ id: S.Union([S.String, S.Number]), name: S.String })),
    ),
  ),
  lines: S.Array(
    S.Struct({
      id: S.optional(S.Union([S.String, S.Number])),
      name: S.optional(S.NullOr(S.String)),
      primaryValue: S.optional(S.NullOr(S.Number)),
    }),
  ),
});
export const key = (name: string) =>
  name.trim().toLowerCase().replaceAll("’", "'");
export function parsePrices(input: unknown): Prices {
  const { core, items, lines } = S.decodeUnknownSync(Overview)(input);
  const rate = core.primary === "exalted" ? 1 : core.rates?.exalted;
  if (!rate || rate <= 0 || !Number.isFinite(rate))
    throw Error("Missing Exalted rate");
  const names = new Map(items?.map((i) => [i.id, i.name]));
  const result: Prices = {};
  for (const line of lines) {
    const name = line.name || (line.id !== undefined && names.get(line.id));
    const value = (line.primaryValue ?? 0) * rate;
    if (name && value > 0 && Number.isFinite(value)) result[key(name)] = value;
  }
  return result;
}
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
const cache = S.Struct({
  league: S.String,
  fetched: S.Number,
  prices: S.Record(S.String, Price),
});
export async function cached(league: string): Promise<Book> {
  try {
    const b = S.decodeUnknownSync(cache)(await Bun.file(file).json());
    if (b.league === league) return { ...b, status: "Cached" };
  } catch {}
  return { league, status: "No prices", prices: {}, fetched: 0 };
}
export const refresh = (league: string) =>
  Effect.gen(function* () {
    const batches = yield* Effect.forEach(
      types,
      (type) =>
        Effect.tryPromise(async (signal) => {
          const endpoint = type.startsWith("Unique")
            ? "stash/current/item/overview"
            : "exchange/current/overview";
          const url =
            "https://poe.ninja/poe2/api/economy/" +
            endpoint +
            "?league=" +
            encodeURIComponent(league) +
            "&type=" +
            type;
          const result = await fetch(url, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
          });
          if (!result.ok) throw Error("HTTP " + result.status);
          return parsePrices(await result.json());
        }).pipe(Effect.catch(() => Effect.succeed(null))),
      { concurrency: 3 },
    );
    const old = yield* Effect.promise(() => cached(league));
    const good = batches.filter((b) => b && Object.keys(b).length > 0);
    if (!good.length)
      return { ...old, status: old.fetched ? "Offline / cached" : "Offline" };
    const partial = good.length !== types.length;
    const prices: Prices = Object.assign(
      {},
      partial ? old.prices : {},
      ...good,
      { "exalted orb": 1 },
    );
    const book = {
      league,
      prices,
      fetched: Date.now(),
      status: partial ? "Partial" : "Live",
    };
    yield* Effect.tryPromise(async () => {
      const tmp = file + "." + process.pid + ".json";
      await Bun.write(tmp, JSON.stringify(book));
      renameSync(tmp, file);
    }).pipe(Effect.catch(() => Effect.void));
    return book;
  });
export function offers(st: Station, level: number, prices: Prices) {
  const index = Number(
    Object.entries(db.runes).find(
      ([, name]) => key(name) === key(st.rune),
    )?.[0] ?? st.index,
  );
  if (!st.unique && (index < 0 || st.slot < 0 || st.slot >= st.holes))
    return [];
  return db.recipes
    .filter((r) => {
      if (
        r.size > st.holes ||
        (level && r.maxLevel && (level < r.minLevel || level > r.maxLevel))
      )
        return false;
      if (st.unique) return true;
      return (
        r.runeIdx[st.slot] === index &&
        (r.size === st.holes ||
          db.runeWeights.some(
            (w) =>
              w.rune === index &&
              w.pos === st.slot + 1 &&
              w.size === r.size &&
              (!level || level >= w.minLevel),
          ))
      );
    })
    .map((r) => {
      const name = r.reward?.name || r.description;
      const count = Math.max(1, r.rewardCount);
      return {
        name,
        count,
        runes: r.runes,
        ex: (prices[key(name)] || 0) * count,
      };
    })
    .sort((a, b) => b.ex - a.ex);
}
