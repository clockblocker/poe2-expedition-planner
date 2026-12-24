import { Schema as S } from "effect";

const index = S.Int.check(S.isGreaterThanOrEqualTo(0));
const positive = S.Int.check(S.isGreaterThan(0));
const level = S.Int.check(S.isBetween({ minimum: 1, maximum: 100 }));

const RewardShape = S.Struct({
  /** Zero-based BaseItemTypes row in this game build. */
  idx: index,
  /** Item metadata path. Prefer this over the row number across patches. */
  id: S.NonEmptyString,
  /** English item name used to look up market prices. */
  name: S.NonEmptyString,
}).annotate({
  identifier: "RecipeReward",
  description: "Item referenced by Expedition2Recipes.Reward.",
});
export interface Reward extends S.Schema.Type<typeof RewardShape> {}
export const Reward: S.Codec<Reward> = RewardShape;

const WeightShape = S.Struct({
  /** Zero-based row of the highlighted rune in Expedition2Runes. */
  rune: index,
  /** One-based highlighted slot. A station's zero-based slot is pos - 1. */
  pos: positive,
  /** Number of runes in the shorter recipe, not the station capacity. */
  size: positive,
  /** Minimum area level for this partial recipe. */
  minLevel: level,
  /** Upper bound recorded by the game. The planner uses only the minimum for partial matches. */
  maxLevel: level,
})
  .check(
    S.makeFilter(
      (w) =>
        (w.pos <= w.size && w.minLevel <= w.maxLevel) ||
        "Invalid slot or area level range",
    ),
  )
  .annotate({
    identifier: "RuneWeight",
    description:
      "One Expedition2RunesWeights entry for partial recipe matching.",
  });
export interface RuneWeight extends S.Schema.Type<typeof WeightShape> {}
export const RuneWeight: S.Codec<RuneWeight> = WeightShape;

const digest = S.String.check(S.isPattern(/^[a-f0-9]{64}$/));
const Source = S.Struct({
  /** Version of the checked-in catalog format. */
  format: S.Literal(1),
  /** Steam build ID, or null when the installation has no app manifest. */
  steamBuild: S.NullOr(S.NonEmptyString),
  /** SHA-256 of each uncompressed English .datc64 table. */
  tables: S.Struct({
    Expedition2Runes: digest,
    Expedition2Recipes: digest,
    Expedition2RunesWeights: digest,
    BaseItemTypes: digest,
  }),
});

/** Generation accepts new game IDs. App builds restrict them to the generated literals. */
export function recipeSchema<R extends string, Id extends string>(
  rune: S.Codec<R>,
  id: S.Codec<Id>,
) {
  return S.Struct({
    /** Zero-based Expedition2Recipes row. May change between builds. */
    row: index,
    /** Game recipe identifier. Use RecipeIds for autocompletion. */
    id,
    /** Required rune slots. Both rune arrays have exactly this length. */
    size: positive,
    /** Ordered zero-based references into the catalog's rune table. */
    runeIdx: S.NonEmptyArray(index),
    /** English rune names in placement order, including duplicates. */
    runes: S.NonEmptyArray(rune),
    /** Concrete reward, or null when the game supplies only a description. */
    reward: S.NullOr(Reward),
    /** Number of items granted by this recipe. */
    rewardCount: positive,
    /** Game text for outcomes such as a random unique item. May contain markup. */
    description: S.String,
    /** Zero-based ExpeditionCategory row. */
    category: index,
    /** Inclusive minimum area level. */
    minLevel: level,
    /** Inclusive maximum area level. */
    maxLevel: level,
  })
    .check(
      S.makeFilter((r) => {
        if (r.size !== r.runes.length || r.size !== r.runeIdx.length)
          return "Rune count does not match recipe size";
        if (r.minLevel > r.maxLevel) return "Inverted area level range";
        return (
          r.reward !== null ||
          r.description.trim().length > 0 ||
          "Expected a reward or description"
        );
      }),
    )
    .annotate({
      identifier: "ExpeditionRecipe",
      description: "One ordered runeshape recipe and its reward.",
    });
}

type Row = S.Schema.Type<ReturnType<typeof recipeSchema>>;
export function catalogSchema<R extends string, T extends Row>(
  rune: S.Codec<R>,
  recipe: S.Codec<T>,
) {
  return S.Struct({
    /** Version and source table fingerprints for this extraction. */
    source: Source,
    /** Maps zero-based game row numbers to rune names. */
    runes: S.Record(S.String, rune),
    /** All recipes in game table order. */
    recipes: S.NonEmptyArray(recipe),
    /** Partial recipe rules. Multiple rows can share a rune and slot. */
    runeWeights: S.NonEmptyArray(RuneWeight),
  })
    .check(
      S.makeFilter(({ runes, recipes, runeWeights }) => {
        const names = Object.values(runes);
        if (
          !names.length ||
          new Set(names).size !== names.length ||
          names.some((_, i) => !Object.hasOwn(runes, i))
        )
          return "Expected distinct runes indexed from zero";
        const ids = new Set<string>();
        for (const [row, r] of recipes.entries()) {
          if (row !== r.row || ids.has(r.id))
            return "Duplicate recipe ID or misplaced row at " + r.id;
          ids.add(r.id);
          if (r.runeIdx.some((n, i) => runes[n] !== r.runes[i]))
            return "Invalid rune reference in " + r.id;
        }
        return (
          runeWeights.every((w) => Object.hasOwn(runes, w.rune)) ||
          "Unknown rune in partial recipe rules"
        );
      }),
    )
    .annotate({
      identifier: "ExpeditionCatalog",
      description: "English Expedition recipes from one PoE2 build.",
    });
}
