import {
  MOD_BY_ID,
  MOD_BY_NAME,
  PREFIXES,
  SUFFIXES,
  TABLET_MODS,
  type TabletMod,
} from "./catalog";
import {
  Trade2Scanner,
  loadCurrencyRates,
  loadTabletCache,
  scanCombos,
  scanSingles,
  selectFromCache,
} from "./market";
import {
  POE2_SEARCH_LIMIT,
  compileTabletRegex,
  type BlueCombo,
  type JackpotSpec,
} from "./regex";

// Default curated preset based on live PoE2 Conquerors of Wraeclast Trade2 scans:
// - Jackpot singles (~2+ div even as 1-mod blue tablets):
//   * of Undertaking (Map has 1 additional random Modifier)
//   * of Remnants (+30-40% Surpassing chance for additional Verisium Remnant)
// - High-synergy blue 2-mod combos (top global prefixes × top Expedition suffixes)
const DEFAULT_JACKPOTS: readonly JackpotSpec[] = [
  { modId: "TowerMapAdditionalModifier" }, // of Undertaking
  { modId: "TowerExpeditionChanceForVerisiumRemnant" }, // of Remnants
];

const DEFAULT_COMBO_PREFIXES = [
  "TowerMonsterEffectiveness1", // Challenger's
  "TowerDroppedItemRarityIncrease1", // Collector's
  "TowerPackSizeIncrease1", // Breeding
  "TowerRarePackIncrease1", // Brimming
  "TowerMonsterRarityIncrease1", // Abounding
] as const;

const DEFAULT_COMBO_SUFFIXES = [
  "TowerExpeditionChanceForTwinnedElites", // of Twins
  "TowerExpedition2RunicModPassoverChance", // of Ancient Fiends
  "TowerExpeditionIncreasedVerisium", // of Verisium
  "TowerExpeditionRunicMonsters", // of Runes
  "TowerExpeditionLogbookIncrease", // of Knowledge
  "TowerExpeditionFrozenBosses", // of Preservation
] as const;

function resolveMod(input: string): TabletMod {
  const byId = MOD_BY_ID.get(input);
  if (byId) return byId;
  const byName = MOD_BY_NAME.get(input.trim().toLowerCase());
  if (byName) return byName;
  const partial = TABLET_MODS.filter((m) =>
    m.name.toLowerCase().includes(input.trim().toLowerCase()),
  );
  if (partial.length === 1) return partial[0];
  throw Error(
    `Unknown or ambiguous tablet mod "${input}". Run with --list to see all 37 mods.`,
  );
}

function parseList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function getArg(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function printCatalog() {
  console.log(`Expedition Tablet Prefixes (${PREFIXES.length}):`);
  for (const m of PREFIXES) {
    console.log(
      `  ${m.name.padEnd(16)} (${String(m.min + "-" + m.max).padEnd(5)})  ${m.lines[0]}`,
    );
  }
  console.log(`\nExpedition Tablet Suffixes (${SUFFIXES.length}):`);
  for (const m of SUFFIXES) {
    console.log(
      `  ${m.name.padEnd(20)} (${String(m.min + "-" + m.max).padEnd(6)})  [${m.group}]  ${m.lines[0]}`,
    );
  }
}

function printUsage() {
  console.log(`Usage: bun run tablet:regex [options]

Generates a verified PoE2 stash search regex (<= 250 chars) that highlights
blue (Magic) Expedition Tablets with jackpot single mods or valuable 2-mod
Prefix+Suffix combos so you don't overroll them with Orb of Alchemy.

Options:
  --list                     List all 37 rollable Expedition Tablet mods
  --min <ex>                 Minimum #5 floor price in Exalted Orbs (default: 100)
  --scan                     Scan live PoE2 Trade2 floor prices (singles + top combos)
  --scan-singles             Scan single-mod floor prices via Trade2 API (all 37 or --mods)
  --scan-combos              Scan P×S combo floor prices via Trade2 API
  --mods <a,b,...>           Limit --scan-singles to specific mods (names or IDs)
  --league <name>            Override league name (default from prices-cache.json)
  --jackpots <a,b,...>       Custom jackpot mod names/IDs (e.g. "of Undertaking,of Remnants")
  --prefixes <a,b,...>       Custom combo prefixes (paired with --suffixes)
  --suffixes <a,b,...>       Custom combo suffixes (paired with --prefixes)
  --blue-only                Match jackpots by Magic affix name too (shorter, Magic only)
  --max-chars <n>            Max stash search length (default: ${POE2_SEARCH_LIMIT})
  --help                     Show this help
`);
}

function selectPlan(
  customJackpots: readonly string[],
  customPrefixes: readonly string[],
  customSuffixes: readonly string[],
  cache: Awaited<ReturnType<typeof loadTabletCache>>,
  minEx: number,
): { jackpots: readonly JackpotSpec[]; combos: readonly BlueCombo[]; source: string } {
  if (customJackpots.length || customPrefixes.length || customSuffixes.length) {
    const jackpots = customJackpots.map((raw) => {
      const [name, minStr] = raw.split(":");
      const mod = resolveMod(name);
      return {
        modId: mod.id,
        minRoll: minStr ? Number(minStr) : undefined,
        floorEx: cache.singles[mod.id]?.p5,
      };
    });
    const pIds = customPrefixes.map((s) => resolveMod(s).id);
    const sIds = customSuffixes.map((s) => resolveMod(s).id);
    const combos = pIds.flatMap((prefixId) =>
      sIds.map((suffixId) => ({
        prefixId,
        suffixId,
        floorEx: cache.combos[`${prefixId}:${suffixId}`]?.p5,
      })),
    );
    return { jackpots, combos, source: "custom CLI selection" };
  }
  if (
    Object.keys(cache.singles).length > 0 ||
    Object.keys(cache.combos).length > 0
  ) {
    const selected = selectFromCache(cache, minEx);
    return {
      jackpots: selected.jackpots,
      combos: selected.combos,
      source: `live cache (${cache.league}, >= ${minEx} ex #5 floor)`,
    };
  }
  return {
    jackpots: DEFAULT_JACKPOTS,
    combos: DEFAULT_COMBO_PREFIXES.flatMap((prefixId) =>
      DEFAULT_COMBO_SUFFIXES.map((suffixId) => ({ prefixId, suffixId })),
    ),
    source: "default Expedition Tablet preset (run --scan for live prices)",
  };
}

async function main() {
  const args = Bun.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printUsage();
  if (args.includes("--list")) return printCatalog();

  const minEx = Number(getArg(args, "--min") ?? "100");
  const maxChars = Number(getArg(args, "--max-chars") ?? POE2_SEARCH_LIMIT);
  const blueOnly = args.includes("--blue-only");
  const rates = await loadCurrencyRates(getArg(args, "--league"));
  let cache = await loadTabletCache(rates.league, rates);

  const customJackpots = parseList(getArg(args, "--jackpots"));
  const customPrefixes = parseList(getArg(args, "--prefixes"));
  const customSuffixes = parseList(getArg(args, "--suffixes"));
  const scanModFilter = parseList(getArg(args, "--mods"));

  const doScanAll = args.includes("--scan");
  const doScanSingles = doScanAll || args.includes("--scan-singles");
  const doScanCombos = doScanAll || args.includes("--scan-combos");

  if (doScanSingles || doScanCombos) {
    const scanner = new Trade2Scanner({
      league: rates.league,
      rates,
      minUses: 10,
      rarity: "magic",
    });
    if (doScanSingles) {
      const targetMods = scanModFilter.length
        ? scanModFilter.map(resolveMod)
        : TABLET_MODS;
      console.error(
        `Scanning ${targetMods.length} single-mod floors for ${rates.league} (1 div = ${rates.divineEx.toFixed(1)} ex)...`,
      );
      cache = await scanSingles(cache, scanner, targetMods);
    }
    if (doScanCombos) {
      const pIds = customPrefixes.length
        ? customPrefixes.map((s) => resolveMod(s).id)
        : [...DEFAULT_COMBO_PREFIXES];
      const sIds = customSuffixes.length
        ? customSuffixes.map((s) => resolveMod(s).id)
        : [...DEFAULT_COMBO_SUFFIXES];
      console.error(
        `Scanning ${pIds.length}×${sIds.length} blue combos for ${rates.league}...`,
      );
      cache = await scanCombos(cache, scanner, pIds, sIds);
    }
  }

  const { jackpots, combos, source } = selectPlan(
    customJackpots,
    customPrefixes,
    customSuffixes,
    cache,
    minEx,
  );
  const result = compileTabletRegex({
    jackpots,
    combos,
    maxChars,
    rareSafeJackpots: !blueOnly,
  });

  console.log(`Source: ${source}`);
  console.log(
    `Length: ${result.length}/${maxChars} chars  |  Verified: ${result.verified.expectedMatches}/${result.verified.totalCases} blue tablet cases (FP=${result.verified.falsePositives.length}, FN=${result.verified.falseNegatives.length})`,
  );
  console.log("\nStash Regex (paste directly into PoE2 search box):");
  console.log(result.search || "(no mods matched threshold)");
  console.log("\nClauses:");
  for (const c of result.clauses) {
    const price =
      c.floorEx !== undefined ? `  (~${Math.round(c.floorEx)} ex)` : "";
    console.log(
      `  [${c.kind.padEnd(7)}] ${c.pattern.padEnd(42)}  ${c.label}${price}`,
    );
  }
  if (result.dropped.length) {
    console.log(
      `\nDropped to fit ${maxChars}-char limit: ${result.dropped.join(", ")}`,
    );
  }
  if (
    result.verified.falsePositives.length ||
    result.verified.falseNegatives.length
  ) {
    console.error("Verification warning:", result.verified);
    process.exit(1);
  }
}

if (import.meta.main) await main();
