import assert from "node:assert/strict";
import { Schema } from "effect";
import { Catalog, Recipe, RecipeId, RuneName } from "../build/recipes";
import snapshot from "../data/expedition2_recipes.json";
import { catalog } from "../recipes/catalog";
import { RecipeIds, Runes } from "../recipes/generated";

const decoded = Schema.decodeUnknownSync(Catalog, {
  onExcessProperty: "error",
})(snapshot);
assert.deepEqual(decoded, catalog);
assert.deepEqual(Schema.encodeSync(Catalog)(decoded), snapshot);
assert.deepEqual(Object.entries(RecipeId.enums), Object.entries(RecipeIds));
assert.deepEqual(Object.entries(RuneName.enums), Object.entries(Runes));

const jewel = decoded.recipes.find(
  (row) => row.id === RecipeId.enums.Slot5PerfectJewellersOrb1,
);
assert.equal(jewel?.runes[0], RuneName.enums.Prismatic);
assert.equal(jewel?.reward?.name, "Perfect Jeweller's Orb");
assert.match(
  Schema.resolveAnnotations(Recipe.fields.runeIdx)?.description ?? "",
  /zero-based/,
);

const accepts = Schema.is(Recipe);
const first = snapshot.recipes[0];
assert(!accepts({ ...first, reward: undefined }));
assert(!accepts({ ...first, id: "UnknownRecipe" }));
assert(!accepts({ ...first, runes: ["UnknownRune"] }));
assert(!accepts({ ...first, row: -1 }));
console.log(
  `Matched ${decoded.recipes.length} recipes, ${Object.keys(decoded.runes).length} runes and ${decoded.runeWeights.length} rules. Round trip, annotations and enum checks passed.`,
);
