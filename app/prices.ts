import type { Station } from "./contract";
import db from "../data/expedition2_recipes.json";

export type Prices = Record<string, number>;
export const key = (name: string) =>
  name.trim().toLowerCase().replaceAll("’", "'");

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
