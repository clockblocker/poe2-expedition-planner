import { Schema as S } from "effect";
import type * as Raw from "./generated";

type Recipe = typeof Raw.Recipe.Type;
type Weight = typeof Raw.RuneWeight.Type;
type Catalog = typeof Raw.Catalog.Type;

function levelIssue({ minLevel, maxLevel }: Recipe | Weight) {
  if (minLevel > maxLevel)
    return { path: ["maxLevel"], issue: "Maximum level is below the minimum" };
}

export function recipeIssue(row: Recipe) {
  for (const field of ["runes", "runeIdx"] as const) {
    if (row[field].length !== row.size)
      return {
        path: [field],
        issue: `Expected ${row.size} runes for ${row.id}`,
      };
  }
  if (row.reward === null && !row.description.trim())
    return { path: ["description"], issue: "Expected a reward or description" };
  return levelIssue(row);
}

export function weightIssue(row: Weight) {
  if (row.pos > row.size)
    return { path: ["pos"], issue: "Highlighted slot exceeds the recipe size" };
  return levelIssue(row);
}

// Run row checks in the same pass as lookups. Keep reflect-cpp's array
// validators and field annotations intact, including on nested rows.
export const catalogRules = S.makeFilter<Catalog>(
  ({ runes, recipes, runeWeights }) => {
    const names = new Set<string>();
    const count = Object.keys(runes).length;
    for (let i = 0; i < count; i++) {
      if (!Object.hasOwn(runes, i))
        return { path: ["runes", i], issue: "Missing rune row" };
      if (names.has(runes[i]))
        return { path: ["runes", i], issue: "Duplicate rune " + runes[i] };
      names.add(runes[i]);
    }

    const ids = new Set<string>();
    for (const [i, row] of recipes.entries()) {
      const invalid = recipeIssue(row);
      if (invalid)
        return { path: ["recipes", i, ...invalid.path], issue: invalid.issue };
      if (row.row !== i)
        return { path: ["recipes", i, "row"], issue: `Expected row ${i}` };
      if (ids.has(row.id))
        return {
          path: ["recipes", i, "id"],
          issue: "Duplicate recipe " + row.id,
        };
      ids.add(row.id);
      for (const [slot, index] of row.runeIdx.entries()) {
        if (runes[index] !== row.runes[slot])
          return {
            path: ["recipes", i, "runeIdx", slot],
            issue: `Rune row ${index} does not resolve to ${row.runes[slot]} in ${row.id}`,
          };
      }
    }

    for (const [i, row] of runeWeights.entries()) {
      const invalid = weightIssue(row);
      if (invalid)
        return {
          path: ["runeWeights", i, ...invalid.path],
          issue: invalid.issue,
        };
      if (!Object.hasOwn(runes, row.rune))
        return {
          path: ["runeWeights", i, "rune"],
          issue: "Unknown rune row " + row.rune,
        };
    }
  },
);
