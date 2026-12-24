import { beforeAll, expect, test } from "bun:test";
import snapshot from "../../data/expedition2_recipes.json";
import { buildGenerator, render } from "./generate";

beforeAll(buildGenerator, 120_000);

const recipe = {
  ...snapshot.recipes[0],
  id: "2SlotNewRecipe",
  size: 2,
  runeIdx: [0, 0],
  runes: ["NewRune", "NewRune"],
};
const candidate = {
  source: snapshot.source,
  runes: { 0: "NewRune" },
  recipes: [recipe],
  runeWeights: [{ rune: 0, pos: 2, size: 2, minLevel: 1, maxLevel: 100 }],
};

test("a new patch can introduce recipe IDs and runes together", async () => {
  const { json, code } = await render(candidate);
  expect(JSON.parse(json)).toEqual(candidate);
  expect(code).toContain('["Slot2NewRecipe"]: "2SlotNewRecipe"');
  expect(code).toContain('["NewRune"]: "NewRune"');
});

test("candidate bindings enforce the same relationships before publication", async () => {
  for (const [change, path] of [
    [{ size: 3 }, '["recipes"][0]["runes"]'],
    [{ runeIdx: [0, 1] }, '["recipes"][0]["runeIdx"][1]'],
    [{ minLevel: 90, maxLevel: 80 }, '["recipes"][0]["maxLevel"]'],
  ] as const) {
    await expect(
      render({ ...candidate, recipes: [{ ...recipe, ...change }] }),
    ).rejects.toThrow(path);
  }
  await expect(
    render({
      ...candidate,
      runeWeights: [{ ...candidate.runeWeights[0], rune: 1 }],
    }),
  ).rejects.toThrow('["runeWeights"][0]["rune"]');
});
