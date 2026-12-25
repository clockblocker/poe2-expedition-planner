import { expect, test } from "bun:test";
import {
  MOD_BY_ID,
  PREFIXES,
  SUFFIXES,
  TABLET_MODS,
  renderBlueTooltip,
} from "./catalog";
import {
  POE2_SEARCH_LIMIT,
  compileTabletRegex,
  explicitToken,
  matchesTooltip,
  nameToken,
} from "./regex";

test("catalog covers all 13 prefixes and 24 suffixes with unique IDs, names, and stat hashes", () => {
  expect(PREFIXES).toHaveLength(13);
  expect(SUFFIXES).toHaveLength(24);
  expect(new Set(TABLET_MODS.map((m) => m.id)).size).toBe(37);
  expect(new Set(TABLET_MODS.map((m) => m.name)).size).toBe(37);
  expect(new Set(TABLET_MODS.map((m) => m.statId)).size).toBe(37);
});

test("every single mod has unambiguous name and explicit tokens across the full pool", () => {
  for (const mod of TABLET_MODS) {
    const nt = nameToken(mod);
    const et = explicitToken(mod);
    expect(nt.length).toBeGreaterThanOrEqual(2);
    expect(et.length).toBeGreaterThanOrEqual(2);
    const compiled = compileTabletRegex({
      jackpots: [{ modId: mod.id }],
      combos: [],
    });
    expect(compiled.verified.falsePositives).toEqual([]);
    expect(compiled.verified.falseNegatives).toEqual([]);
  }
});

test("compiles jackpots and blue combos into one compact verified regex with zero false positives", () => {
  const result = compileTabletRegex({
    jackpots: [
      { modId: "TowerMapAdditionalModifier", floorEx: 630 },
      { modId: "TowerExpeditionChanceForVerisiumRemnant", floorEx: 640 },
    ],
    combos: [
      {
        prefixId: "TowerMonsterEffectiveness1",
        suffixId: "TowerExpeditionChanceForTwinnedElites",
        floorEx: 140,
      },
      {
        prefixId: "TowerPackSizeIncrease1",
        suffixId: "TowerExpeditionChanceForTwinnedElites",
        floorEx: 120,
      },
      {
        prefixId: "TowerMonsterEffectiveness1",
        suffixId: "TowerExpeditionIncreasedVerisium",
        floorEx: 110,
      },
      {
        prefixId: "TowerPackSizeIncrease1",
        suffixId: "TowerExpeditionIncreasedVerisium",
        floorEx: 105,
      },
    ],
  });

  expect(result.withinLimit).toBe(true);
  expect(result.length).toBeLessThanOrEqual(POE2_SEARCH_LIMIT);
  expect(result.verified.falsePositives).toEqual([]);
  expect(result.verified.falseNegatives).toEqual([]);
  // Two jackpots + one factored 2x2 biclique combo clause.
  expect(result.clauses).toHaveLength(3);

  // Jackpot works even on a 1-mod blue tablet OR a Rare tablet (no magic affix name).
  expect(
    matchesTooltip(result.search, [
      "Bramble Crest",
      "Expedition Tablet",
      "Map has 1 additional random Modifier",
    ]),
  ).toBe(true);

  // Wanted blue combo highlights, while half-matching junk combos do NOT.
  const goodBlue = renderBlueTooltip(
    MOD_BY_ID.get("TowerMonsterEffectiveness1"),
    MOD_BY_ID.get("TowerExpeditionIncreasedVerisium"),
  );
  const badBlue1 = renderBlueTooltip(
    MOD_BY_ID.get("TowerDroppedGoldIncrease1"),
    MOD_BY_ID.get("TowerExpeditionIncreasedVerisium"),
  );
  const badBlue2 = renderBlueTooltip(
    MOD_BY_ID.get("TowerMonsterEffectiveness1"),
    MOD_BY_ID.get("TowerAdditionalShrineChance"),
  );
  expect(matchesTooltip(result.search, goodBlue)).toBe(true);
  expect(matchesTooltip(result.search, badBlue1)).toBe(false);
  expect(matchesTooltip(result.search, badBlue2)).toBe(false);
});

test("supports roll-threshold jackpots without false positives on lower rolls", () => {
  const result = compileTabletRegex({
    jackpots: [{ modId: "TowerExpeditionAdditionalSentinels", minRoll: 2 }],
    combos: [],
  });
  expect(result.verified.falsePositives).toEqual([]);
  expect(result.verified.falseNegatives).toEqual([]);
  expect(
    matchesTooltip(
      result.search,
      renderBlueTooltip(
        undefined,
        MOD_BY_ID.get("TowerExpeditionAdditionalSentinels"),
        undefined,
        2,
      ),
    ),
  ).toBe(true);
  expect(
    matchesTooltip(
      result.search,
      renderBlueTooltip(
        undefined,
        MOD_BY_ID.get("TowerExpeditionAdditionalSentinels"),
        undefined,
        1,
      ),
    ),
  ).toBe(false);
});

test("prunes lowest-value combos first when enforcing a strict character limit", () => {
  const combos = PREFIXES.slice(0, 8).flatMap((p, pi) =>
    SUFFIXES.slice(0, 8).map((s, si) => ({
      prefixId: p.id,
      suffixId: s.id,
      floorEx: 200 - pi * 10 - si,
    })),
  );
  // Make pairs irregular so bicliques cannot collapse to one tiny clause.
  const irregular = combos.filter((_, i) => i % 3 !== 0);
  const result = compileTabletRegex({
    jackpots: [{ modId: "TowerMapAdditionalModifier", floorEx: 650 }],
    combos: irregular,
    maxChars: 90,
  });
  expect(result.length).toBeLessThanOrEqual(90);
  expect(result.withinLimit).toBe(true);
  expect(result.dropped.length).toBeGreaterThan(0);
  expect(result.verified.falsePositives).toEqual([]);
  expect(result.verified.falseNegatives).toEqual([]);
});
