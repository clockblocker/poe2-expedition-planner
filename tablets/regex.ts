import {
  MOD_BY_ID,
  PREFIXES,
  SUFFIXES,
  TABLET_BASE,
  TABLET_IMPLICIT_LINES,
  TABLET_MODS,
  renderBlueTooltip,
  renderModLine,
  type TabletMod,
} from "./catalog";

export const POE2_SEARCH_LIMIT = 250;

export interface BlueCombo {
  readonly prefixId: string;
  readonly suffixId: string;
  readonly floorEx?: number;
}

export interface JackpotSpec {
  readonly modId: string;
  readonly minRoll?: number;
  readonly floorEx?: number;
}

export interface RegexPlan {
  readonly jackpots: readonly JackpotSpec[];
  readonly combos: readonly BlueCombo[];
  readonly maxChars?: number;
  /** Match jackpots by explicit line so they also highlight on rare tablets (default true). */
  readonly rareSafeJackpots?: boolean;
}

export interface RegexClause {
  readonly kind: "jackpot" | "combo";
  readonly pattern: string;
  readonly label: string;
  readonly floorEx?: number;
}

export interface CompiledRegex {
  readonly search: string;
  readonly length: number;
  readonly withinLimit: boolean;
  readonly clauses: readonly RegexClause[];
  readonly dropped: readonly string[];
  readonly verified: {
    readonly totalCases: number;
    readonly expectedMatches: number;
    readonly falsePositives: readonly string[];
    readonly falseNegatives: readonly string[];
  };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function allRenderedLines(mod: TabletMod): string[] {
  const out = new Set<string>();
  for (let v = mod.min; v <= mod.max; v++) {
    out.add(renderModLine(mod, v).toLowerCase());
  }
  return [...out];
}

// Common phrases on other tablet types (Breach/Delirium/Ritual/etc.) so tokens
// stay clean even if the user runs the regex on a mixed tablet dump tab.
const CROSS_TABLET_NOISE = [
  "to contain an additional",
  "contains an additional",
  "increased quantity of",
  "increased chance to contain",
  "additional breach",
  "additional delirium",
  "additional ritual",
  "additional abyss",
  "breach tablet",
  "delirium tablet",
  "ritual tablet",
  "abyss tablet",
  "irradiated tablet",
  "overseer tablet",
  "temple tablet",
] as const;

// Lowercase strings from every OTHER mod (names + rendered explicit lines) plus
// every blue title line not containing `target`, so a token can never collide
// even across "<Prefix> Expedition Tablet <Suffix>" word boundaries.
function forbiddenTextsFor(target: TabletMod): string[] {
  const out: string[] = [
    TABLET_BASE.toLowerCase(),
    ...TABLET_IMPLICIT_LINES.map((l) => l.toLowerCase()),
    ...CROSS_TABLET_NOISE,
  ];
  for (const mod of TABLET_MODS) {
    if (mod.id === target.id) continue;
    out.push(mod.name.toLowerCase());
    out.push(...allRenderedLines(mod));
  }
  for (const p of PREFIXES) {
    if (p.id === target.id) continue;
    out.push(`${p.name} ${TABLET_BASE}`.toLowerCase());
    for (const s of SUFFIXES) {
      if (s.id === target.id) continue;
      out.push(`${p.name} ${TABLET_BASE} ${s.name}`.toLowerCase());
    }
  }
  for (const s of SUFFIXES) {
    if (s.id === target.id) continue;
    out.push(`${TABLET_BASE} ${s.name}`.toLowerCase());
  }
  return out;
}

function scoreCandidate(token: string, minLen: number): number {
  let penalty = Math.max(token.length, minLen) * 10;
  if (token.length < minLen) penalty += (minLen - token.length) * 25;
  if (token.startsWith(" ") || token.endsWith(" ")) penalty += 20;
  if (token.includes(" ")) {
    penalty += 6;
    // Penalize dangling 1-character fragments around spaces like "n an" or "of v".
    if (token.split(" ").some((part) => part.length < 2)) penalty += 14;
  }
  if (/[^a-z ]/.test(token)) penalty += 6;
  return penalty;
}

function shortestUniqueSubstring(
  requiredIn: readonly string[],
  forbiddenIn: readonly string[],
  minLen = 4,
): string {
  const anchor = requiredIn[0];
  let best = "";
  let bestScore = Infinity;
  const startLen = Math.min(minLen, anchor.length);
  for (const floorLen of [startLen, 2]) {
    for (let len = floorLen; len <= anchor.length; len++) {
      if (len * 10 > bestScore) break;
      for (let i = 0; i + len <= anchor.length; i++) {
        const sub = anchor.slice(i, i + len);
        if (!sub.trim() || /\d/.test(sub)) continue;
        if (!requiredIn.every((s) => s.includes(sub))) continue;
        if (!forbiddenIn.some((s) => s.includes(sub))) {
          const score = scoreCandidate(sub, floorLen);
          if (score < bestScore) {
            bestScore = score;
            best = escapeRegex(sub);
          }
        }
      }
      // Also consider end-of-line anchored suffix (e.g. "nant$" for "...Verisium Remnant")
      const tail = anchor.slice(anchor.length - len);
      if (
        tail.trim() &&
        !/\d/.test(tail) &&
        requiredIn.every((s) => s.endsWith(tail)) &&
        !forbiddenIn.some((s) => s.endsWith(tail))
      ) {
        const score = scoreCandidate(tail, floorLen) + 12;
        if (score < bestScore) {
          bestScore = score;
          best = escapeRegex(tail) + "$";
        }
      }
    }
    if (best) break;
  }
  if (!best) throw Error(`No unique token found for "${anchor}"`);
  return best;
}

/** Shortest unique lowercase substring matching a mod's Magic affix name. */
export function nameToken(mod: TabletMod, minLen = 4): string {
  const forbidden = forbiddenTextsFor(mod);
  return shortestUniqueSubstring([mod.name.toLowerCase()], forbidden, minLen);
}

/** Shortest unique lowercase substring matching a mod's explicit tooltip line(s). */
export function explicitToken(mod: TabletMod, minLen = 4): string {
  const forbidden = forbiddenTextsFor(mod);
  return shortestUniqueSubstring(allRenderedLines(mod), forbidden, minLen);
}

function integerRangePattern(min: number, max: number): string {
  if (min === max) return String(min);
  const values: string[] = [];
  for (let v = min; v <= max; v++) values.push(String(v));
  // Compact single-digit or same-tens ranges like 5-7 -> [5-7], 35-39 -> 3[5-9]
  if (min >= 0 && max <= 9) return `[${min}-${max}]`;
  const parts: string[] = [];
  let cur = min;
  while (cur <= max) {
    const tens = Math.floor(cur / 10);
    const end = Math.min(max, tens * 10 + 9);
    if (cur === end) parts.push(String(cur));
    else if (tens === 0) parts.push(`[${cur}-${end}]`);
    else parts.push(`${tens}[${cur % 10}-${end % 10}]`);
    cur = end + 1;
  }
  return parts.length === 1 ? parts[0] : `(${parts.join("|")})`;
}

/** Regex fragment matching a single jackpot mod (optionally with a minimum roll). */
export function jackpotPattern(
  spec: JackpotSpec,
  rareSafe = true,
  minLen = 4,
): string {
  const mod = MOD_BY_ID.get(spec.modId);
  if (!mod) throw Error(`Unknown tablet mod: ${spec.modId}`);
  const minRoll = spec.minRoll ?? mod.min;
  if (minRoll <= mod.min) {
    return rareSafe ? explicitToken(mod, minLen) : nameToken(mod, minLen);
  }
  const clamped = Math.min(mod.max, minRoll);
  const numRe = integerRangePattern(clamped, mod.max);
  // Build pattern on the rendered explicit line(s) for rolls >= clamped.
  const qualified: string[] = [];
  for (let v = clamped; v <= mod.max; v++)
    qualified.push(renderModLine(mod, v).toLowerCase());
  const forbidden = forbiddenTextsFor(mod);
  for (let v = mod.min; v < clamped; v++)
    forbidden.push(renderModLine(mod, v).toLowerCase());

  const tail = shortestUniqueSubstring(
    qualified.map((line) => line.replace(/^\D*\d+%?\s*/, "")),
    forbidden.filter((s) => !qualified.some((q) => q.includes(s))),
  ).trim();
  const sample = qualified[0];
  const pct = sample.includes("%") ? "%" : "";
  const plus = sample.includes("+") ? "\\+" : "";
  const candidate = `${plus}${numRe}${pct}.*${tail}`;
  const re = new RegExp(candidate, "i");
  if (
    qualified.every((line) => re.test(line)) &&
    forbidden.every((line) => !re.test(line))
  )
    return candidate;

  // Fallback: match the full rendered template anchored around the roll range.
  const tpl = (
    mod.lines.length > 1 && clamped > 1 ? mod.lines[1] : mod.lines[0]
  ).toLowerCase();
  return escapeRegex(tpl).replace("\\{0\\}", numRe);
}

const wrapGroup = (tokens: readonly string[]) =>
  tokens.length === 1 ? tokens[0] : `(${tokens.join("|")})`;

type Biclique = { prefixes: string[]; suffixes: string[]; floorEx?: number };

function factorByPrefix(combos: readonly BlueCombo[]): Biclique[] {
  // Group prefixes that share the exact same set of suffixes.
  const byPrefix = new Map<string, Set<string>>();
  const floorByPair = new Map<string, number>();
  for (const c of combos) {
    const set = byPrefix.get(c.prefixId) ?? new Set<string>();
    set.add(c.suffixId);
    byPrefix.set(c.prefixId, set);
    if (c.floorEx !== undefined)
      floorByPair.set(`${c.prefixId}:${c.suffixId}`, c.floorEx);
  }
  const bySuffixSet = new Map<string, { prefixes: string[]; suffixes: string[] }>();
  for (const [p, sSet] of byPrefix) {
    const suffixes = [...sSet].sort();
    const key = suffixes.join(",");
    const entry = bySuffixSet.get(key) ?? { prefixes: [], suffixes };
    entry.prefixes.push(p);
    bySuffixSet.set(key, entry);
  }
  return [...bySuffixSet.values()].map(({ prefixes, suffixes }) => {
    const floors = prefixes.flatMap((p) =>
      suffixes
        .map((s) => floorByPair.get(`${p}:${s}`))
        .filter((v): v is number => v !== undefined),
    );
    return {
      prefixes: prefixes.sort(),
      suffixes,
      floorEx: floors.length ? Math.min(...floors) : undefined,
    };
  });
}

function factorBySuffix(combos: readonly BlueCombo[]): Biclique[] {
  const bySuffix = new Map<string, Set<string>>();
  const floorByPair = new Map<string, number>();
  for (const c of combos) {
    const set = bySuffix.get(c.suffixId) ?? new Set<string>();
    set.add(c.prefixId);
    bySuffix.set(c.suffixId, set);
    if (c.floorEx !== undefined)
      floorByPair.set(`${c.prefixId}:${c.suffixId}`, c.floorEx);
  }
  const byPrefixSet = new Map<string, { prefixes: string[]; suffixes: string[] }>();
  for (const [s, pSet] of bySuffix) {
    const prefixes = [...pSet].sort();
    const key = prefixes.join(",");
    const entry = byPrefixSet.get(key) ?? { prefixes, suffixes: [] };
    entry.suffixes.push(s);
    byPrefixSet.set(key, entry);
  }
  return [...byPrefixSet.values()].map(({ prefixes, suffixes }) => {
    const floors = prefixes.flatMap((p) =>
      suffixes
        .map((s) => floorByPair.get(`${p}:${s}`))
        .filter((v): v is number => v !== undefined),
    );
    return {
      prefixes,
      suffixes: suffixes.sort(),
      floorEx: floors.length ? Math.min(...floors) : undefined,
    };
  });
}

function renderBicliques(
  groups: readonly Biclique[],
  pTok: Map<string, string>,
  sTok: Map<string, string>,
): RegexClause[] {
  return groups.map((g) => {
    const pPart = wrapGroup(g.prefixes.map((id) => pTok.get(id)!));
    const sPart = wrapGroup(g.suffixes.map((id) => sTok.get(id)!));
    const pNames = g.prefixes.map((id) => MOD_BY_ID.get(id)!.name).join("/");
    const sNames = g.suffixes.map((id) => MOD_BY_ID.get(id)!.name).join("/");
    return {
      kind: "combo",
      pattern: `${pPart}.*${sPart}`,
      label: `[${pNames}] + [${sNames}]`,
      floorEx: g.floorEx,
    };
  });
}

function bestComboClauses(
  combos: readonly BlueCombo[],
  minLen = 4,
): RegexClause[] {
  if (!combos.length) return [];
  const pTok = new Map(PREFIXES.map((m) => [m.id, nameToken(m, minLen)]));
  const sTok = new Map(SUFFIXES.map((m) => [m.id, nameToken(m, minLen)]));
  const a = renderBicliques(factorByPrefix(combos), pTok, sTok);
  const b = renderBicliques(factorBySuffix(combos), pTok, sTok);
  const lenA = a.map((c) => c.pattern).join("|").length;
  const lenB = b.map((c) => c.pattern).join("|").length;
  return lenA <= lenB ? a : b;
}

/** Matches PoE2 stash search: case-insensitive, tested line-by-line (`.` never crosses `\n`). */
export function matchesTooltip(
  search: string,
  tooltipLines: readonly string[],
): boolean {
  const inner =
    search.startsWith('"') && search.endsWith('"')
      ? search.slice(1, -1)
      : search;
  if (!inner) return false;
  const re = new RegExp(inner, "i");
  return tooltipLines.some((line) => re.test(line));
}

function shouldMatchBlue(
  jackpots: readonly JackpotSpec[],
  comboSet: ReadonlySet<string>,
  prefix?: TabletMod,
  suffix?: TabletMod,
  prefixRoll?: number,
  suffixRoll?: number,
): boolean {
  for (const j of jackpots) {
    const min = j.minRoll ?? MOD_BY_ID.get(j.modId)!.min;
    if (prefix && prefix.id === j.modId && (prefixRoll ?? prefix.max) >= min)
      return true;
    if (suffix && suffix.id === j.modId && (suffixRoll ?? suffix.max) >= min)
      return true;
  }
  if (prefix && suffix && comboSet.has(`${prefix.id}:${suffix.id}`))
    return true;
  return false;
}

function verifyAgainstAllBlueTablets(
  search: string,
  jackpots: readonly JackpotSpec[],
  combos: readonly BlueCombo[],
) {
  const comboSet = new Set(combos.map((c) => `${c.prefixId}:${c.suffixId}`));
  const falsePositives: string[] = [];
  const falseNegatives: string[] = [];
  let totalCases = 0;
  let expectedMatches = 0;

  const checkCase = (
    p?: TabletMod,
    s?: TabletMod,
    pr?: number,
    sr?: number,
  ) => {
    totalCases++;
    const lines = renderBlueTooltip(p, s, pr, sr);
    const want = shouldMatchBlue(jackpots, comboSet, p, s, pr, sr);
    const got = matchesTooltip(search, lines);
    if (want) expectedMatches++;
    if (got && !want) falsePositives.push(`${lines[0]} (${pr ?? "-"}/${sr ?? "-"})`);
    if (!got && want) falseNegatives.push(`${lines[0]} (${pr ?? "-"}/${sr ?? "-"})`);
  };

  // Test 1-mod prefix tablets (min & max roll)
  for (const p of PREFIXES) {
    checkCase(p, undefined, p.min, undefined);
    if (p.max !== p.min) checkCase(p, undefined, p.max, undefined);
  }
  // Test 1-mod suffix tablets (min & max roll)
  for (const s of SUFFIXES) {
    checkCase(undefined, s, undefined, s.min);
    if (s.max !== s.min) checkCase(undefined, s, undefined, s.max);
  }
  // Test all 13 × 24 = 312 2-mod blue tablets (min & max rolls)
  for (const p of PREFIXES) {
    for (const s of SUFFIXES) {
      checkCase(p, s, p.min, s.min);
      if (p.max !== p.min || s.max !== s.min) checkCase(p, s, p.max, s.max);
    }
  }
  return { totalCases, expectedMatches, falsePositives, falseNegatives };
}

/**
 * Compile jackpots + blue 2-mod combos into a single quoted PoE2 stash regex,
 * staying within PoE2's 250-char search box limit and verifying 0 false positives.
 */
export function compileTabletRegex(plan: RegexPlan): CompiledRegex {
  const maxChars = plan.maxChars ?? POE2_SEARCH_LIMIT;
  const rareSafe = plan.rareSafeJackpots ?? true;

  // Deduplicate jackpots and filter out any combos already covered by a full jackpot.
  const fullJackpots = new Set(
    plan.jackpots
      .filter((j) => {
        const mod = MOD_BY_ID.get(j.modId);
        return mod && (j.minRoll ?? mod.min) <= mod.min;
      })
      .map((j) => j.modId),
  );
  const activeCombos = plan.combos.filter(
    (c) => !fullJackpots.has(c.prefixId) && !fullJackpots.has(c.suffixId),
  );

  const buildFor = (combos: readonly BlueCombo[], minLen: number) => {
    const jackpotClauses: RegexClause[] = plan.jackpots.map((j) => {
      const mod = MOD_BY_ID.get(j.modId);
      if (!mod) throw Error(`Unknown mod ${j.modId}`);
      const rollTag =
        j.minRoll && j.minRoll > mod.min ? ` (>=${j.minRoll})` : "";
      return {
        kind: "jackpot",
        pattern: jackpotPattern(j, rareSafe, minLen),
        label: `${mod.name}${rollTag}`,
        floorEx: j.floorEx,
      };
    });
    const clauses = [...jackpotClauses, ...bestComboClauses(combos, minLen)];
    const body = clauses.map((c) => c.pattern).join("|");
    return { clauses, search: body ? `"${body}"` : "" };
  };

  // Prefer readable >=4-char tokens when comfortably under maxChars; tighten
  // automatically to 3 then 2 chars before pruning any combos.
  const build = (combos: readonly BlueCombo[]) => {
    for (const minLen of [4, 3, 2]) {
      const attempt = buildFor(combos, minLen);
      if (attempt.search.length <= maxChars || minLen === 2) return attempt;
    }
    return buildFor(combos, 2);
  };

  // Sort combos by floorEx descending so if pruning is needed for 250 chars,
  // highest-value combos are always kept.
  const keptCombos = [...activeCombos].sort(
    (a, b) => (b.floorEx ?? 0) - (a.floorEx ?? 0),
  );
  const dropped: string[] = [];

  let current = build(keptCombos);
  while (current.search.length > maxChars && keptCombos.length > 0) {
    const removed = keptCombos.pop()!;
    const p = MOD_BY_ID.get(removed.prefixId)?.name ?? removed.prefixId;
    const s = MOD_BY_ID.get(removed.suffixId)?.name ?? removed.suffixId;
    dropped.push(`${p} + ${s}`);
    current = build(keptCombos);
  }

  const verified = verifyAgainstAllBlueTablets(
    current.search,
    plan.jackpots,
    keptCombos,
  );
  return {
    search: current.search,
    length: current.search.length,
    withinLimit: current.search.length <= maxChars,
    clauses: current.clauses,
    dropped,
    verified,
  };
}
