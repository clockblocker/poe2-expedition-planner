import { Schema as S } from "effect";
import {
  MOD_BY_ID,
  PREFIXES,
  SUFFIXES,
  TABLET_BASE,
  TABLET_IMPLICIT_STAT,
  TABLET_MODS,
  type TabletMod,
} from "./catalog";

const UA = "poe2-expedition-planner/1.0";
const TRADE2 = "https://www.pathofexile.com/api/trade2";
export const CACHE_FILE = "tablet-prices.json";

export const PriceEntry = S.Struct({
  fetched: S.Finite,
  total: S.Int,
  p1: S.Finite,
  p5: S.Finite,
  p10: S.Finite,
});
export type PriceEntry = typeof PriceEntry.Type;

export const TabletPriceCache = S.Struct({
  version: S.Literal(1),
  league: S.String,
  divineEx: S.Finite,
  chaosEx: S.Finite,
  baseline: S.optional(PriceEntry),
  singles: S.Record(S.String, PriceEntry),
  combos: S.Record(S.String, PriceEntry),
});
export type TabletPriceCache = typeof TabletPriceCache.Type;
const CacheCodec = S.fromJsonString(TabletPriceCache, { space: 2 });

export interface CurrencyRates {
  readonly league: string;
  readonly divineEx: number;
  readonly chaosEx: number;
  readonly alchEx: number;
  readonly regalEx: number;
  readonly vaalEx: number;
  readonly annulEx: number;
}

const PricesCacheShape = S.fromJsonString(
  S.Struct({
    league: S.String,
    categories: S.Record(
      S.String,
      S.Struct({ prices: S.Record(S.String, S.Finite) }),
    ),
  }),
);

export async function loadCurrencyRates(
  leagueOverride?: string,
): Promise<CurrencyRates> {
  const fallback: CurrencyRates = {
    league: leagueOverride || "Conquerors of Wraeclast",
    divineEx: 315,
    chaosEx: 12.8,
    alchEx: 1,
    regalEx: 1,
    vaalEx: 4.2,
    annulEx: 115,
  };
  try {
    const file = Bun.file("prices-cache.json");
    if (!(await file.exists())) return fallback;
    const parsed = S.decodeUnknownSync(PricesCacheShape)(await file.text());
    const c = parsed.categories.Currency?.prices ?? {};
    return {
      league: leagueOverride || parsed.league || fallback.league,
      divineEx: c["divine orb"] ?? fallback.divineEx,
      chaosEx: c["chaos orb"] ?? fallback.chaosEx,
      alchEx: c["orb of alchemy"] ?? fallback.alchEx,
      regalEx: c["regal orb"] ?? fallback.regalEx,
      vaalEx: c["vaal orb"] ?? fallback.vaalEx,
      annulEx: c["orb of annulment"] ?? fallback.annulEx,
    };
  } catch {
    return fallback;
  }
}

export function priceToEx(
  amount: number,
  currency: string,
  rates: CurrencyRates,
): number {
  switch (currency) {
    case "exalted":
      return amount;
    case "divine":
      return amount * rates.divineEx;
    case "chaos":
      return amount * rates.chaosEx;
    case "alch":
    case "alchemy":
      return amount * rates.alchEx;
    case "regal":
      return amount * rates.regalEx;
    case "vaal":
      return amount * rates.vaalEx;
    case "annul":
      return amount * rates.annulEx;
    default:
      return amount;
  }
}

export async function loadTabletCache(
  league: string,
  rates: CurrencyRates,
): Promise<TabletPriceCache> {
  const empty: TabletPriceCache = {
    version: 1,
    league,
    divineEx: rates.divineEx,
    chaosEx: rates.chaosEx,
    singles: {},
    combos: {},
  };
  try {
    const f = Bun.file(CACHE_FILE);
    if (!(await f.exists())) return empty;
    const decoded = S.decodeUnknownSync(CacheCodec)(await f.text());
    return decoded.league === league ? decoded : empty;
  } catch {
    return empty;
  }
}

export async function saveTabletCache(cache: TabletPriceCache): Promise<void> {
  const text = S.encodeSync(CacheCodec)(cache);
  await Bun.write(CACHE_FILE, text + "\n");
}

type WindowRule = { max: number; periodMs: number };

class RateLimiter {
  private timestamps: number[] = [];
  private notBefore = 0;
  private rules: WindowRule[] = [
    { max: 4, periodMs: 12_000 },
    { max: 12, periodMs: 65_000 },
    { max: 26, periodMs: 310_000 },
  ];

  async waitSlot(log: (msg: string) => void): Promise<void> {
    for (;;) {
      const now = Date.now();
      let sleepMs = Math.max(0, this.notBefore - now);
      for (const r of this.rules) {
        const recent = this.timestamps.filter((t) => now - t < r.periodMs);
        if (recent.length >= r.max) {
          const wait = recent[0] + r.periodMs - now + 500;
          if (wait > sleepMs) sleepMs = wait;
        }
      }
      if (sleepMs <= 0) {
        this.timestamps.push(now);
        const maxPeriod = Math.max(...this.rules.map((r) => r.periodMs));
        this.timestamps = this.timestamps.filter((t) => now - t < maxPeriod);
        return;
      }
      log(`Rate limit pacing: waiting ${(sleepMs / 1000).toFixed(1)}s...`);
      await Bun.sleep(sleepMs);
    }
  }

  observe(resp: Response, log: (msg: string) => void): number {
    const now = Date.now();
    const retryAfter = Number(resp.headers.get("retry-after") ?? "0");
    if (resp.status === 429) {
      const wait = Math.max(retryAfter, 10) * 1000 + 500;
      this.notBefore = Math.max(this.notBefore, now + wait);
      log(`HTTP 429 received; backing off ${(wait / 1000).toFixed(1)}s`);
      return wait;
    }
    const limitHdr = resp.headers.get("x-rate-limit-ip");
    const stateHdr = resp.headers.get("x-rate-limit-ip-state");
    if (limitHdr && stateHdr) {
      const limits = limitHdr.split(",").map((s) => s.split(":").map(Number));
      const states = stateHdr.split(",").map((s) => s.split(":").map(Number));
      // Adopt server rules with safety margin so server cur never reaches max.
      this.rules = limits
        .filter(([max, sec]) => max > 1 && sec > 0 && sec <= 600)
        .map(([max, sec]) => ({
          max: Math.max(1, max - (max >= 20 ? 4 : max >= 10 ? 3 : 1)),
          periodMs: sec * 1000 + 3000,
        }));
      for (let i = 0; i < Math.min(limits.length, states.length); i++) {
        const [cur, , penalty] = states[i];
        const [max, sec] = limits[i];
        if (penalty > 0) {
          const wait = penalty * 1000 + 1000;
          this.notBefore = Math.max(this.notBefore, now + wait);
          return wait;
        }
        // Sync proactively when server bucket is almost full (e.g. from prior runs).
        if (cur >= max - 1 && sec <= 300) {
          const wait = Math.min(sec, 65) * 1000 + 1000;
          this.notBefore = Math.max(this.notBefore, now + wait);
        }
      }
    }
    return 0;
  }
}

const SearchResponse = S.Struct({
  id: S.String,
  total: S.Int,
  result: S.Array(S.String),
});
const FetchResponse = S.Struct({
  result: S.Array(
    S.Struct({
      listing: S.Struct({
        price: S.optional(
          S.Struct({ amount: S.Finite, currency: S.String }),
        ),
      }),
    }),
  ),
});

export interface ScanOptions {
  readonly league: string;
  readonly rates: CurrencyRates;
  readonly minUses?: number;
  readonly rarity?: "magic" | "any";
  readonly maxAgeMs?: number;
  readonly log?: (msg: string) => void;
}

export class Trade2Scanner {
  private readonly searchLimit = new RateLimiter();
  private readonly fetchLimit = new RateLimiter();
  private readonly log: (msg: string) => void;

  constructor(private readonly opts: ScanOptions) {
    this.log = opts.log ?? ((m) => console.error(m));
  }

  async queryFloor(
    stats: readonly { id: string; min?: number }[],
  ): Promise<PriceEntry | null> {
    const minUses = this.opts.minUses ?? 10;
    const filters: Record<string, unknown> = {
      misc_filters: { filters: { corrupted: { option: "false" } } },
    };
    if ((this.opts.rarity ?? "magic") === "magic") {
      filters.type_filters = { filters: { rarity: { option: "magic" } } };
    }
    const statFilters = [
      { id: TABLET_IMPLICIT_STAT, value: { min: minUses } },
      ...stats.map((s) =>
        s.min !== undefined
          ? { id: s.id, value: { min: s.min } }
          : { id: s.id },
      ),
    ];

    for (let attempt = 0; attempt < 2; attempt++) {
      await this.searchLimit.waitSlot(this.log);
      const resp = await fetch(
        `${TRADE2}/search/poe2/${encodeURIComponent(this.opts.league)}`,
        {
          method: "POST",
          headers: {
            "User-Agent": UA,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            query: {
              status: { option: "securable" },
              type: TABLET_BASE,
              stats: [{ type: "and", filters: statFilters }],
              filters,
            },
            sort: { price: "asc" },
          }),
        },
      );
      const backoff = this.searchLimit.observe(resp, this.log);
      if (resp.status === 429) {
        if (backoff > 120_000) {
          this.log("Rate limit penalty too long; stopping scan early.");
          return null;
        }
        await Bun.sleep(backoff);
        continue;
      }
      if (!resp.ok) {
        this.log(`Trade2 search HTTP ${resp.status}`);
        return null;
      }
      const search = S.decodeUnknownSync(SearchResponse)(await resp.json());
      if (!search.result.length) {
        return { fetched: Date.now(), total: 0, p1: 0, p5: 0, p10: 0 };
      }

      const chunk = search.result.slice(0, 10);
      await this.fetchLimit.waitSlot(this.log);
      const fResp = await fetch(
        `${TRADE2}/fetch/${chunk.join(",")}?query=${search.id}&realm=poe2`,
        { headers: { "User-Agent": UA, Accept: "application/json" } },
      );
      const fBackoff = this.fetchLimit.observe(fResp, this.log);
      if (!fResp.ok) {
        this.log(`Trade2 fetch HTTP ${fResp.status}`);
        if (fBackoff > 0 && fBackoff <= 60_000) await Bun.sleep(fBackoff);
        return null;
      }
      const fetched = S.decodeUnknownSync(FetchResponse)(await fResp.json());
      const prices = fetched.result
        .flatMap((r) => (r.listing.price ? [r.listing.price] : []))
        .map((p) => priceToEx(p.amount, p.currency, this.opts.rates))
        .sort((a, b) => a - b);
      const p1 = prices[0] ?? 0;
      const p5 = prices[Math.min(4, prices.length - 1)] ?? 0;
      const p10 = prices[prices.length - 1] ?? 0;
      return { fetched: Date.now(), total: search.total, p1, p5, p10 };
    }
    return null;
  }
}

export function isFresh(
  entry: PriceEntry | undefined,
  maxAgeMs: number,
  now = Date.now(),
): boolean {
  return !!entry && now - entry.fetched < maxAgeMs;
}

export async function scanSingles(
  cache: TabletPriceCache,
  scanner: Trade2Scanner,
  mods: readonly TabletMod[] = TABLET_MODS,
  maxAgeMs = 6 * 60 * 60_000,
): Promise<TabletPriceCache> {
  const singles = { ...cache.singles };
  let baseline = cache.baseline;
  if (!isFresh(baseline, maxAgeMs)) {
    const res = await scanner.queryFloor([]);
    if (res) {
      baseline = res;
      await saveTabletCache({ ...cache, baseline, singles });
    }
  }
  for (const mod of mods) {
    if (isFresh(singles[mod.id], maxAgeMs)) continue;
    const res = await scanner.queryFloor([{ id: mod.statId }]);
    if (!res) break;
    singles[mod.id] = res;
    console.error(
      `  [${mod.slot}] ${mod.name.padEnd(20)} total=${String(res.total).padStart(5)}  #1=${Math.round(res.p1)} ex  #5=${Math.round(res.p5)} ex`,
    );
    await saveTabletCache({ ...cache, baseline, singles });
  }
  return { ...cache, baseline, singles };
}

export async function scanCombos(
  cache: TabletPriceCache,
  scanner: Trade2Scanner,
  prefixIds: readonly string[],
  suffixIds: readonly string[],
  maxAgeMs = 6 * 60 * 60_000,
): Promise<TabletPriceCache> {
  const combos = { ...cache.combos };
  for (const pId of prefixIds) {
    const p = MOD_BY_ID.get(pId);
    if (!p || p.slot !== "P") continue;
    for (const sId of suffixIds) {
      const s = MOD_BY_ID.get(sId);
      if (!s || s.slot !== "S") continue;
      const key = `${p.id}:${s.id}`;
      if (isFresh(combos[key], maxAgeMs)) continue;
      const res = await scanner.queryFloor([
        { id: p.statId },
        { id: s.statId },
      ]);
      if (!res) return { ...cache, combos };
      combos[key] = res;
      console.error(
        `  [P+S] ${(p.name + " + " + s.name).padEnd(36)} total=${String(res.total).padStart(4)}  #1=${Math.round(res.p1)} ex  #5=${Math.round(res.p5)} ex`,
      );
      await saveTabletCache({ ...cache, combos });
    }
  }
  return { ...cache, combos };
}

export function selectFromCache(
  cache: TabletPriceCache,
  minEx: number,
  minListings = 1,
) {
  const jackpots: { modId: string; floorEx: number }[] = [];
  const jackpotSet = new Set<string>();
  for (const mod of TABLET_MODS) {
    const e = cache.singles[mod.id];
    if (e && e.total >= minListings && e.p5 >= minEx) {
      jackpots.push({ modId: mod.id, floorEx: e.p5 });
      jackpotSet.add(mod.id);
    }
  }
  jackpots.sort((a, b) => b.floorEx - a.floorEx);

  const combos: { prefixId: string; suffixId: string; floorEx: number }[] = [];
  for (const p of PREFIXES) {
    if (jackpotSet.has(p.id)) continue;
    for (const s of SUFFIXES) {
      if (jackpotSet.has(s.id)) continue;
      const e = cache.combos[`${p.id}:${s.id}`];
      if (e && e.total >= minListings && e.p5 >= minEx) {
        combos.push({ prefixId: p.id, suffixId: s.id, floorEx: e.p5 });
      }
    }
  }
  combos.sort((a, b) => b.floorEx - a.floorEx);
  return { jackpots, combos };
}
