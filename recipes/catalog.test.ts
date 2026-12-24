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
  RuneWeight,
} from "./schema";
import { joinTables, readTable } from "./codegen/extract";

test("the generated names cover the entire snapshot in table order", () => {
  expect(Object.values(Runes)).toEqual(Object.values(catalog.runes));
  expect(Object.values(RecipeIds)).toEqual(
    catalog.recipes.map((recipe) => recipe.id),
  );
  expect(S.is(RuneName)("Prismatic")).toBe(true);
  expect(S.is(RuneName)("MissingRune")).toBe(false);
  expect(S.is(RecipeId)("UnknownRecipe")).toBe(false);
  expect<unknown>(S.encodeSync(Catalog)(catalog)).toEqual(snapshot);
  expect(S.resolveAnnotations(Recipe.fields.runeIdx)?.description).toContain(
    "zero-based",
  );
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

test("reflect-cpp enforces numeric limits, required fields and nonempty lists", () => {
  const row = snapshot.recipes[0];
  const accepts = S.is(Recipe);
  expect(accepts({ ...row, minLevel: 1, maxLevel: 100 })).toBe(true);
  const reward = recipeById(RecipeIds.Slot5PerfectJewellersOrb1)?.reward;
  for (const change of [
    { reward: undefined },
    { id: "UnknownRecipe" },
    { runes: ["UnknownRune"] },
    { row: -1 },
    { row: 0x100000000 },
    { row: NaN },
    { row: Infinity },
    { minLevel: 0 },
    { maxLevel: 101 },
    { rewardCount: 0 },
    { size: 0 },
    { runeIdx: [] },
    { runes: [] },
    { reward: { ...reward, name: "" } },
    { reward: { ...reward, id: "" } },
  ])
    expect(accepts({ ...row, ...change })).toBe(false);

  const { source, runeWeights } = snapshot;
  const valid = S.is(Catalog);
  expect(valid({ ...snapshot, source: { ...source, steamBuild: null } })).toBe(
    true,
  );
  for (const change of [
    { source: { ...source, format: 2 } },
    { source: { ...source, steamBuild: "" } },
    {
      source: { ...source, tables: { ...source.tables, BaseItemTypes: "bad" } },
    },
    { runes: {} },
    { recipes: [] },
    { runeWeights: [] },
    { runeWeights: [{ ...runeWeights[0], pos: 0 }] },
    { runeWeights: [{ ...runeWeights[0], size: 0 }] },
    { runeWeights: [{ ...runeWeights[0], minLevel: 0 }] },
    { runeWeights: [{ ...runeWeights[0], maxLevel: 101 }] },
  ])
    expect(valid({ ...snapshot, ...change })).toBe(false);
});

test("row rules apply both individually and inside the catalog", () => {
  const row = snapshot.recipes[0];
  const valid = S.is(Catalog);
  for (const change of [
    { size: row.size + 1 },
    { runes: row.runes.slice(1) },
    { runeIdx: row.runeIdx.slice(1) },
    { minLevel: 80, maxLevel: 70 },
    { reward: null, description: "  " },
  ]) {
    const invalid = { ...row, ...change };
    expect(S.is(Recipe)(invalid)).toBe(false);
    expect(valid({ ...snapshot, recipes: [invalid] })).toBe(false);
  }
  const weight = snapshot.runeWeights[0];
  for (const change of [
    { pos: weight.size + 1 },
    { minLevel: 80, maxLevel: 70 },
  ]) {
    const invalid = { ...weight, ...change };
    expect(S.is(RuneWeight)(invalid)).toBe(false);
    expect(valid({ ...snapshot, runeWeights: [invalid] })).toBe(false);
  }
});

test("catalog errors point to the inconsistent field or rune slot", () => {
  const decode = S.decodeUnknownSync(Catalog);
  const {
    runes,
    recipes: [row],
    runeWeights: [weight],
  } = snapshot;
  const invalid = (change: object, path: string) =>
    expect(() => decode({ ...snapshot, ...change })).toThrow(path);
  invalid({ recipes: [row, { ...row, row: 1 }] }, '["recipes"][1]["id"]');
  invalid({ recipes: [{ ...row, row: 1 }] }, '["recipes"][0]["row"]');
  invalid(
    { recipes: [{ ...row, minLevel: 80, maxLevel: 70 }] },
    '["recipes"][0]["maxLevel"]',
  );
  invalid({ runes: { ...runes, 1: runes[0] } }, '["runes"][1]');
  invalid({ runes: { 0: runes[0], 2: runes[2] } }, '["runes"][1]');
  for (const index of [999, (row.runeIdx[1] + 1) % Object.keys(runes).length]) {
    const runeIdx = row.runeIdx.with(1, index);
    invalid({ recipes: [{ ...row, runeIdx }] }, '["recipes"][0]["runeIdx"][1]');
  }
  invalid(
    { runeWeights: [{ ...weight, rune: 999 }] },
    '["runeWeights"][0]["rune"]',
  );
  invalid(
    { runeWeights: [{ ...weight, pos: weight.size + 1 }] },
    '["runeWeights"][0]["pos"]',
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
