import type { Station } from "../contracts/frame";
import { catalog } from "../../recipes/catalog";
import type { Recipe, RuneName } from "../../recipes/schema";

export type Prices = Record<string, number>;
export const key = (name: string) =>
  name.trim().toLowerCase().replaceAll("’", "'");

const runeIndex = new Map(
  Object.entries(catalog.runes).map(([row, name]) => [key(name), Number(row)]),
);

// Preserve table order for ties. A partial match is eligible at the earliest
// minimum level of any weight for this rune, position and recipe size.
const recipesBySlot = new Map<string, Recipe[]>();
const partialLevels = new Map<string, number>();
for (const recipe of catalog.recipes) {
  for (const [slot, rune] of recipe.runeIdx.entries()) {
    const id = rune + ":" + slot;
    const rows = recipesBySlot.get(id) ?? [];
    rows.push(recipe);
    recipesBySlot.set(id, rows);
  }
}
for (const weight of catalog.runeWeights) {
  const id = weight.rune + ":" + (weight.pos - 1) + ":" + weight.size;
  partialLevels.set(
    id,
    Math.min(partialLevels.get(id) ?? Infinity, weight.minLevel),
  );
}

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
  const id = index + ":" + st.slot;
  const candidates = st.unique
    ? catalog.recipes
    : (recipesBySlot.get(id) ?? []);
  return candidates
    .filter((r) => {
      if (
        r.size > st.holes ||
        (level && (level < r.minLevel || level > r.maxLevel))
      )
        return false;
      if (st.unique || r.size === st.holes) return true;
      const minimum = partialLevels.get(id + ":" + r.size);
      return minimum !== undefined && (!level || level >= minimum);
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
