import { expect, test } from "bun:test";
import { Schema as S } from "effect";
import snapshot from "../data/expedition2_recipes.json";
import { catalog, recipeById } from "./catalog";
import {
  Catalog,
  Recipe,
  RecipeId,
  RecipeIds,
  RuneName,
  Runes,
} from "./generated";
import { joinTables, readTable } from "./codegen/extract";

test("the generated names cover the entire snapshot in table order", () => {
  expect(Object.values(Runes)).toEqual(Object.values(catalog.runes));
  expect(Object.values(RecipeIds)).toEqual(
    catalog.recipes.map((recipe) => recipe.id),
  );
  expect(S.is(RuneName)("Prismatic")).toBe(true);
  expect(S.is(RuneName)("MissingRune")).toBe(false);
  expect(S.is(RecipeId)("UnknownRecipe")).toBe(false);
  expect(S.encodeSync(Catalog)(catalog)).toEqual(catalog);
});

test("recipe lookups preserve placement order, stack sizes and description-only rewards", () => {
  const jewel = recipeById(RecipeIds.Slot5PerfectJewellersOrb1);
  expect(jewel?.runes).toEqual([
    Runes.Prismatic,
    Runes.Adaptive,
    Runes.Death,
    Runes.Life,
    Runes.Gasp,
  ]);
  expect(jewel?.reward?.name).toBe("Perfect Jeweller's Orb");
  expect(recipeById(RecipeIds.Slot7ChaosOrb10)?.rewardCount).toBe(10);
  expect(recipeById(RecipeIds.Slot10Bait)).toMatchObject({
    reward: null,
    description: "Krillson's Bay Key",
  });
});

test("reject broken references, duplicate IDs, inconsistent lengths and invalid ranges", () => {
  const row = snapshot.recipes[0];
  const accepts = S.is(Recipe);
  expect(accepts({ ...row, size: row.size + 1 })).toBe(false);
  expect(accepts({ ...row, minLevel: 80, maxLevel: 70 })).toBe(false);
  expect(accepts({ ...row, reward: null, description: "" })).toBe(false);
  const valid = S.is(Catalog);
  expect(valid({ ...snapshot, recipes: [row, { ...row, row: 1 }] })).toBe(false);
  expect(
    valid({
      ...snapshot,
      recipes: [{ ...row, runeIdx: row.runeIdx.map(() => 999) }],
    }),
  ).toBe(false);
  const weight = snapshot.runeWeights[0];
  expect(valid({ ...snapshot, runeWeights: [{ ...weight, pos: 0 }] })).toBe(
    false,
  );
  expect(valid({ ...snapshot, runeWeights: [{ ...weight, rune: 999 }] })).toBe(
    false,
  );
});

test("joining game tables resolves row zero and rejects dangling references", () => {
  const recipe = {
    Id: "2SlotExample",
    Runes: [0, 0],
    Description: "",
    RuneCountRequired: 2,
    MinLevelReq: 1,
    MaxLevelReq: 100,
    Reward: 0,
    RewardCount: 3,
    Category: 0,
  };
  const tables = {
    Expedition2Runes: [{ Id: "Fire" }],
    BaseItemTypes: [{ Id: "Metadata/Test", Name: "Example" }],
    Expedition2Recipes: [recipe],
    Expedition2RunesWeights: [
      {
        RecipeRuneCount: 2,
        HighlightedRuneSlot: 1,
        HighlightedRune: 0,
        MinAreaLevel: 1,
        MaxAreaLevel: 9,
      },
    ],
  };
  expect(joinTables(tables).recipes[0]).toMatchObject({
    runes: ["Fire", "Fire"],
    reward: { idx: 0, name: "Example" },
    rewardCount: 3,
  });
  expect(() =>
    joinTables({ ...tables, Expedition2Recipes: [{ ...recipe, Reward: 1 }] }),
  ).toThrow("BaseItemTypes row 1");
  expect(() =>
    joinTables({
      ...tables,
      Expedition2Recipes: [{ ...recipe, Runes: [0, 1] }],
    }),
  ).toThrow("missing rune 1");
});

test("a game table with a changed layout fails before reading fields", () => {
  const bytes = new Uint8Array(4 + 123 + 8);
  bytes[0] = 1;
  bytes.fill(0xbb, 4 + 123);
  expect(() => readTable("Expedition2Runes", bytes)).toThrow(
    "row width changed",
  );
});
