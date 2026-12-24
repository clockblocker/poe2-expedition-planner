import { Schema } from "effect";
import snapshot from "../data/expedition2_recipes.json";
import { Catalog, type Recipe, type RecipeId } from "./schema";

/** Checked-in English recipes, validated once when the module loads. */
export const catalog = Schema.decodeUnknownSync(Catalog, {
  onExcessProperty: "error",
})(snapshot);

/** Look up a recipe by game ID, independent of its row in the current patch. */
export function recipeById(id: RecipeId): Recipe | undefined {
  return catalog.recipes.find((recipe) => recipe.id === id);
}
