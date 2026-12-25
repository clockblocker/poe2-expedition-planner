export type ModSlot = "P" | "S";
export type ModGroup = "global" | "expedition";

export interface TabletMod {
  readonly id: string;
  readonly slot: ModSlot;
  readonly group: ModGroup;
  readonly name: string;
  readonly statId: string;
  readonly min: number;
  readonly max: number;
  /** Exact rendered English mod lines for min (and max when singular/plural differs). */
  readonly lines: readonly string[];
}

export const TABLET_BASE = "Expedition Tablet";
export const TABLET_IMPLICIT_STAT = "implicit.stat_1714888636";
export const TABLET_IMPLICIT_LINES = [
  "Adds a Kalguuran Expedition to a Map",
  "10 uses remaining",
] as const;

// Complete rollable affix pool for Expedition Tablets (Domain 36, GenType 1/2,
// active spawn weight > 0) verified against PoE2 Mods.datc64,
// tablet_stat_descriptions.csd, and the PoE2 Trade2 explicit stats API.
export const TABLET_MODS: readonly TabletMod[] = [
  // --- 13 Global Prefixes ---
  {
    id: "TowerMonsterEffectiveness1",
    slot: "P",
    group: "global",
    name: "Challenger's",
    statId: "explicit.stat_2065500219",
    min: 10,
    max: 15,
    lines: ["Monsters have {0}% increased Effectiveness"],
  },
  {
    id: "TowerDroppedItemRarityIncrease1",
    slot: "P",
    group: "global",
    name: "Collector's",
    statId: "explicit.stat_2306002879",
    min: 8,
    max: 12,
    lines: ["{0}% increased Rarity of Items found in Map"],
  },
  {
    id: "TowerPackSizeIncrease1",
    slot: "P",
    group: "global",
    name: "Breeding",
    statId: "explicit.stat_2017682521",
    min: 5,
    max: 7,
    lines: ["{0}% increased Pack Size in Map"],
  },
  {
    id: "TowerMagicPackIncrease1",
    slot: "P",
    group: "global",
    name: "Teeming",
    statId: "explicit.stat_3873704640",
    min: 30,
    max: 40,
    lines: ["Map has {0}% increased Magic Monsters"],
  },
  {
    id: "TowerRarePackIncrease1",
    slot: "P",
    group: "global",
    name: "Brimming",
    statId: "explicit.stat_3793155082",
    min: 25,
    max: 35,
    lines: ["Map has {0}% increased number of Rare Monsters"],
  },
  {
    id: "TowerMonsterRarityIncrease1",
    slot: "P",
    group: "global",
    name: "Abounding",
    statId: "explicit.stat_4142653832",
    min: 15,
    max: 20,
    lines: ["Map has {0}% increased Monster Rarity"],
  },
  {
    id: "TowerDroppedGoldIncrease1",
    slot: "P",
    group: "global",
    name: "Bountiful",
    statId: "explicit.stat_1276056105",
    min: 25,
    max: 35,
    lines: ["{0}% increased Gold found in Map"],
  },
  {
    id: "TowerExperienceGainIncrease1",
    slot: "P",
    group: "global",
    name: "Elevated",
    statId: "explicit.stat_57434274",
    min: 12,
    max: 18,
    lines: ["{0}% increased Experience gain in Map"],
  },
  {
    id: "TowerRareChestCount1",
    slot: "P",
    group: "global",
    name: "Treasurer's",
    statId: "explicit.stat_231864447",
    min: 2,
    max: 3,
    lines: ["Map contains {0} additional Rare Chests"],
  },
  {
    id: "TowerAdditionalEssence1",
    slot: "P",
    group: "global",
    name: "Crystallised",
    statId: "explicit.stat_395808938",
    min: 1,
    max: 1,
    lines: ["Map contains an additional Essence"],
  },
  {
    id: "TowerAdditionalAzmeriWisp1",
    slot: "P",
    group: "global",
    name: "Azmeri's",
    statId: "explicit.stat_358129101",
    min: 1,
    max: 1,
    lines: ["Map contains 1 additional Azmeri Spirit"],
  },
  {
    id: "TowerAdditionalExile1",
    slot: "P",
    group: "global",
    name: "Exiled",
    statId: "explicit.stat_3550168289",
    min: 1,
    max: 1,
    lines: ["Map is inhabited by 1 additional Rogue Exile"],
  },
  {
    id: "TowerAdditionalStoneCircle",
    slot: "P",
    group: "global",
    name: "Summoner's",
    statId: "explicit.stat_2839545956",
    min: 1,
    max: 1,
    lines: ["Map contains an additional Summoning Circle"],
  },

  // --- 11 Global Suffixes ---
  {
    id: "TowerMapDroppedMapsIncrease",
    slot: "S",
    group: "global",
    name: "of the Cartographer",
    statId: "explicit.stat_2777224821",
    min: 30,
    max: 40,
    lines: ["{0}% increased Quantity of Waystones found in Map"],
  },
  {
    id: "TowerAdditionalShrineChance",
    slot: "S",
    group: "global",
    name: "of Shrines",
    statId: "explicit.stat_689816330",
    min: 70,
    max: 100,
    lines: ["Map has {0}% increased chance to contain Shrines"],
  },
  {
    id: "TowerAdditionalShrine1",
    slot: "S",
    group: "global",
    name: "of the Devoted",
    statId: "explicit.stat_1468737867",
    min: 1,
    max: 1,
    lines: ["Map contains an additional Shrine"],
  },
  {
    id: "TowerAdditionalStrongboxChance",
    slot: "S",
    group: "global",
    name: "of Strongboxes",
    statId: "explicit.stat_4279535856",
    min: 70,
    max: 100,
    lines: ["Map has {0}% increased chance to contain Strongboxes"],
  },
  {
    id: "TowerAdditionalStrongbox1",
    slot: "S",
    group: "global",
    name: "of the Antiquarian",
    statId: "explicit.stat_3240183538",
    min: 1,
    max: 1,
    lines: ["Map contains an additional Strongbox"],
  },
  {
    id: "TowerAdditionalEssenceChance",
    slot: "S",
    group: "global",
    name: "of the Essence",
    statId: "explicit.stat_1825943485",
    min: 70,
    max: 100,
    lines: ["Map has {0}% increased chance to contain Essences"],
  },
  {
    id: "TowerAdditionalSpiritChance",
    slot: "S",
    group: "global",
    name: "of Spirits",
    statId: "explicit.stat_3815617979",
    min: 70,
    max: 100,
    lines: ["Map has {0}% increased chance to contain Azmeri Spirits"],
  },
  {
    id: "TowerAdditionalExileChance",
    slot: "S",
    group: "global",
    name: "of the Exile",
    statId: "explicit.stat_1352729973",
    min: 70,
    max: 100,
    lines: ["Map has {0}% increased chance to contain Rogue Exiles"],
  },
  {
    id: "TowerStoneCircleChance",
    slot: "S",
    group: "global",
    name: "of the Summoning",
    statId: "explicit.stat_267210597",
    min: 70,
    max: 100,
    lines: ["Map has {0}% increased chance to contain a Summoning Circle"],
  },
  {
    id: "TowerMapAdditionalModifier",
    slot: "S",
    group: "global",
    name: "of Undertaking",
    statId: "explicit.stat_588512487",
    min: 1,
    max: 1,
    lines: ["Map has 1 additional random Modifier"],
  },
  {
    id: "TowerMapAdditionalUniqueMonsterModifier",
    slot: "S",
    group: "global",
    name: "of Contest",
    statId: "explicit.stat_3371085671",
    min: 1,
    max: 1,
    lines: ["Unique Monsters have 1 additional Rare Modifier"],
  },

  // --- 13 Expedition-Specific Suffixes ---
  {
    id: "TowerExpeditionExplosionRadius",
    slot: "S",
    group: "expedition",
    name: "of the Demolition",
    statId: "explicit.stat_3039133122",
    min: 5,
    max: 10,
    lines: ["{0}% increased Expedition Explosive Area of Effect in Map"],
  },
  {
    id: "TowerExpeditionLogbookIncrease",
    slot: "S",
    group: "expedition",
    name: "of Knowledge",
    statId: "explicit.stat_1083387327",
    min: 15,
    max: 25,
    lines: [
      "{0}% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map",
    ],
  },
  {
    id: "TowerExpeditionRunicMonsters",
    slot: "S",
    group: "expedition",
    name: "of Runes",
    statId: "explicit.stat_1640965354",
    min: 15,
    max: 25,
    lines: ["Map contains {0}% increased number of Runic Monster Markers"],
  },
  {
    id: "TowerExpeditionIncreasedVerisium",
    slot: "S",
    group: "expedition",
    name: "of Verisium",
    statId: "explicit.stat_3520418269",
    min: 15,
    max: 25,
    lines: ["Monsters from Verisium Remnants drop {0}% increased Verisium"],
  },
  {
    id: "TowerExpeditionUnearthedRares",
    slot: "S",
    group: "expedition",
    name: "of Ancient Evil",
    statId: "explicit.stat_3963944561",
    min: 1,
    max: 2,
    lines: [
      "The first unearthed Runic Monster will be a Rare Monster in Map",
      "The first {0} unearthed Runic Monsters will be Rare Monsters in Map",
    ],
  },
  {
    id: "TowerExpeditionAdditionalSentinels",
    slot: "S",
    group: "expedition",
    name: "of Sentinels",
    statId: "explicit.stat_1109460697",
    min: 1,
    max: 2,
    lines: [
      "Expeditions contain 1 Additional Verisium Sentry in Map",
      "Expeditions contain {0} Additional Verisium Sentries in Map",
    ],
  },
  {
    id: "TowerExpeditionIncreasedMonsterRarity",
    slot: "S",
    group: "expedition",
    name: "of Power",
    statId: "explicit.stat_2905096233",
    min: 15,
    max: 25,
    lines: ["{0}% increased Expedition Monster Rarity in Map"],
  },
  {
    id: "TowerExpeditionFrozenBosses",
    slot: "S",
    group: "expedition",
    name: "of Preservation",
    statId: "explicit.stat_1183698646",
    min: 1,
    max: 1,
    lines: ["Expeditions contain 1 Additional Boss encased in ice in Map"],
  },
  {
    id: "TowerExpeditionBuriedStrongboxes",
    slot: "S",
    group: "expedition",
    name: "of Treasure",
    statId: "explicit.stat_181823691",
    min: 1,
    max: 2,
    lines: [
      "Expeditions contain 1 buried Strongbox in Map",
      "Expeditions contain {0} buried Strongboxes in Map",
    ],
  },
  {
    id: "TowerExpeditionVaalRemnants",
    slot: "S",
    group: "expedition",
    name: "of the Past",
    statId: "explicit.stat_2852112245",
    min: 1,
    max: 2,
    lines: [
      "Expeditions contain 1 Vaal Relic in Map",
      "Expeditions contain {0} Vaal Relics in Map",
    ],
  },
  {
    id: "TowerExpeditionChanceForVerisiumRemnant",
    slot: "S",
    group: "expedition",
    name: "of Remnants",
    statId: "explicit.stat_3653794255",
    min: 30,
    max: 40,
    lines: [
      "Expeditions have +{0}% Surpassing chance to contain an additional Verisium Remnant",
    ],
  },
  {
    id: "TowerExpeditionChanceForTwinnedElites",
    slot: "S",
    group: "expedition",
    name: "of Twins",
    statId: "explicit.stat_779964546",
    min: 30,
    max: 40,
    lines: [
      "Expeditions have +{0}% Surpassing chance to Duplicate Runic Monsters in Map",
    ],
  },
  {
    id: "TowerExpedition2RunicModPassoverChance",
    slot: "S",
    group: "expedition",
    name: "of Ancient Fiends",
    statId: "explicit.stat_3871299443",
    min: 25,
    max: 35,
    lines: [
      "Verisium Remnants have +{0}% chance to add an additional Runic Modifier in Map",
    ],
  },
];

export const PREFIXES = TABLET_MODS.filter((m) => m.slot === "P");
export const SUFFIXES = TABLET_MODS.filter((m) => m.slot === "S");
export const MOD_BY_ID = new Map(TABLET_MODS.map((m) => [m.id, m]));
export const MOD_BY_NAME = new Map(
  TABLET_MODS.map((m) => [m.name.toLowerCase(), m]),
);

export function renderModLine(mod: TabletMod, roll: number): string {
  const template =
    mod.lines.length > 1 && roll > 1 ? mod.lines[1] : mod.lines[0];
  return template.replaceAll("{0}", String(roll));
}

export function renderBlueName(
  prefix?: TabletMod,
  suffix?: TabletMod,
): string {
  return [prefix?.name, TABLET_BASE, suffix?.name].filter(Boolean).join(" ");
}

export function renderBlueTooltip(
  prefix?: TabletMod,
  suffix?: TabletMod,
  prefixRoll?: number,
  suffixRoll?: number,
): readonly string[] {
  const lines = [renderBlueName(prefix, suffix), ...TABLET_IMPLICIT_LINES];
  if (prefix) lines.push(renderModLine(prefix, prefixRoll ?? prefix.max));
  if (suffix) lines.push(renderModLine(suffix, suffixRoll ?? suffix.max));
  return lines;
}
