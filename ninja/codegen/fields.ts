// The docs supply the field names. These reviewed wire types and short hover
// descriptions supply what the tables omit, including optional and nested data.
export type Fields = Record<string, readonly [schema: string, help: string]>;

const id = ["S.String", "Currency identifier within this overview."] as const;
const value = [
  "S.NullOr(S.Finite)",
  "Unit price in core.primary before conversion to exalted orbs.",
] as const;
const text = "S.optional(S.NullOr(S.String))";
const number = "S.optional(S.NullOr(S.Finite))";
const modifiers = "S.optional(S.NullOr(S.Array(Modifier)))";
const trend = [
  "S.optional(S.NullOr(Sparkline))",
  "Recent relative price changes.",
] as const;

export const fields = {
  League: {
    id: ["S.String", "Pass this identifier as the league query parameter."],
    name: ["S.String", "League name for display."],
  },
  CurrencyItem: {
    id,
    name: ["S.String", "Display name used to match recipe rewards."],
    image: [text, "Item image URL."],
    category: [text, "Market category."],
    detailsId: [text, "Item page slug."],
  },
  EconomyCore: {
    primary: [
      "S.String",
      "Reference currency for every primaryValue in this response.",
    ],
    secondary: [text, "Secondary reference currency."],
    rates: [
      "S.optional(S.Record(S.String,S.Finite))",
      "Currency amounts per primary unit, keyed by currency ID.",
    ],
    items: [
      "S.optional(S.Array(CurrencyItem))",
      "Metadata for the reference currencies.",
    ],
  },
  Sparkline: {
    totalChange: [number, "Relative change over the sampled period."],
    data: [
      "S.Array(S.NullOr(S.Finite))",
      "Ordered samples. A null entry indicates missing data.",
    ],
  },
  Modifier: {
    text: ["S.String", "Rendered item modifier."],
    optional: ["S.optional(S.Boolean)", "Whether the modifier is optional."],
    statIds: [
      "S.optional(S.NullOr(S.Array(S.String)))",
      "Stat identifiers when available.",
    ],
  },
  ExchangeLine: {
    id,
    primaryValue: value,
    volumePrimaryValue: [number, "Volume denominated in the primary currency."],
    maxVolumeCurrency: [text, "Currency in the most heavily traded pair."],
    maxVolumeRate: [number, "Exchange rate of that pair."],
    sparkline: trend,
  },
  StashLine: {
    id: ["S.Int", "Numeric listing group ID."],
    itemId: [text, "Item identifier across snapshots."],
    detailsId: [text, "Item page slug."],
    name: ["S.String", "Item name used to match recipe rewards."],
    baseType: [text, "Base item name."],
    variant: [text, "Roll or item variant."],
    category: [text, "Category label reported for this item."],
    primaryValue: value,
    listingCount: [number, "Listings contributing to the estimate."],
    corrupted: ["S.optional(S.Boolean)", "Corruption flag."],
    levelRequired: [number, "Minimum level to equip."],
    limitedTo: [number, "Jewel limit."],
    radius: [text, "Jewel radius label."],
    implicitModifiers: [modifiers, "Implicit stats."],
    explicitModifiers: [modifiers, "Explicit stats."],
    grantedSkillModifiers: [modifiers, "Granted skills."],
    propertyModifiers: [modifiers, "Item properties."],
    requirementModifiers: [modifiers, "Equip requirements."],
    utilityModifiers: [modifiers, "Utility effects."],
    flavourText: [text, "Item flavour text."],
    icon: [text, "Item icon URL."],
    sparkLine: trend,
  },
  ExchangeOverview: {
    core: ["EconomyCore", "Reference currencies and exchange rates."],
    items: [
      "S.Array(CurrencyItem)",
      "Join each line to its item by string ID.",
    ],
    lines: [
      "S.Array(ExchangeLine)",
      "Currency prices for the requested exchange category.",
    ],
  },
  StashOverview: {
    core: ["EconomyCore", "Reference currencies and exchange rates."],
    lines: [
      "S.Array(StashLine)",
      "Items priced from listings, with names on each line.",
    ],
  },
} satisfies Record<string, Fields>;
