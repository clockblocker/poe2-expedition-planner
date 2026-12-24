import { Schema as S } from "effect";
import * as Raw from "./generated";
import { catalogRules, recipeIssue, weightIssue } from "./rules";

export const RuneName = Raw.RuneName;
export type RuneName = typeof RuneName.Type;
export const RecipeId = Raw.RecipeId;
export type RecipeId = typeof RecipeId.Type;

/** Rune names in Expedition2Runes row order. */
export const Runes = RuneName.enums;
/** Hover a recipe ID for its outcome, rune sequence and area levels. */
export const RecipeIds = RecipeId.enums;

export const Reward = Raw.Reward;
export interface Reward extends S.Schema.Type<typeof Reward> {}
export const RuneWeight = Raw.RuneWeight.check(S.makeFilter(weightIssue));
export interface RuneWeight extends S.Schema.Type<typeof RuneWeight> {}

/** Ordered rune sequence and reward for one runeshape monolith recipe. */
export const Recipe = Raw.Recipe.check(S.makeFilter(recipeIssue));
export interface Recipe extends S.Schema.Type<typeof Recipe> {}

/** English recipe data from one build, validated across all rune references. */
export interface Catalog extends S.Schema.Type<typeof Raw.Catalog> {
  readonly recipes: readonly Recipe[];
  readonly runeWeights: readonly RuneWeight[];
}
export const Catalog: S.Codec<Catalog> = Raw.Catalog.check(catalogRules);
