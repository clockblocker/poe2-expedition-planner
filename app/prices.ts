import type { Station } from "./contract";
import { catalog } from "../recipes/catalog";
import type { RuneName } from "../recipes/generated";

export type Prices = Record<string, number>;
export const key = (name: string) =>
  name.trim().toLowerCase().replaceAll("’", "'");

const runeIndex = new Map(
  Object.entries(catalog.runes).map(([row, name]) => [key(name), Number(row)]),
);

export interface Offer {
  /** Item name or the game's description for a random reward. */
  readonly name: string;
  readonly count: number;
  /** Rune sequence in placement order. */
  readonly runes: readonly RuneName[];
  /** Stack value in Exalted Orbs. Unpriced rewards contribute zero. */
  readonly ex: number;
}

export function offers(st: Station, level: number, prices: Prices): Offer[] {
  const index = runeIndex.get(key(st.rune)) ?? st.index;
  if (!st.unique && (index < 0 || st.slot < 0 || st.slot >= st.holes))
    return [];
  return catalog.recipes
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
          catalog.runeWeights.some(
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
