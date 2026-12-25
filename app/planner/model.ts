import type { Config } from "../contracts/config";
import type { Frame, Point } from "../contracts/frame";
import type { RareChestStats } from "../market/chests";
import { offers, type Prices } from "../market/prices";

const categories: Record<string, string> = {
  elitemarker: "runic",
  monstermarker: "normal",
  chestcurrencyrare: "rareCurrency",
  chestcurrency: "currency",
  chestmaps: "maps",
  chestunique: "unique",
  chestleague: "league",
  chestexpedition: "league",
  chest: "chest",
};
function kind(marker: string) {
  if (marker === "cave" || marker === "boss") return marker;
  const lower = marker.toLowerCase();
  return Object.entries(categories).find(([s]) => lower.includes(s))?.[1];
}
function matches(patterns: readonly string[], mod: string) {
  return patterns.some((p) => mod.includes(p.toLowerCase()));
}
function modifiers(all: string[], rules: Config["rules"]) {
  let monsterMultiplier = 1,
    monsterIncrease = 0,
    chestMultiplier = 1,
    chestIncrease = 0,
    eliteCopies = 1;
  for (const m of all) {
    if (m.includes("elitesduplicated")) {
      eliteCopies *= 2;
      continue;
    }
    if (
      m.includes("downside") ||
      (!m.includes("upside") && !m.includes("expeditionrelicmodifier"))
    )
      continue;
    const r = rules.find(
      (rule) =>
        "multiply" in rule &&
        (!rule.patterns.length || matches(rule.patterns, m)),
    );
    if (r && "multiply" in r) {
      const chest = m.includes("chest"),
        monster = m.includes("monster") || m.includes("elite");
      if (monster || (!chest && r.monsters)) {
        monsterMultiplier *= r.multiply;
        monsterIncrease += r.increase;
      }
      if (chest || (!monster && r.chests)) {
        chestMultiplier *= r.multiply;
        chestIncrease += r.increase;
      }
    }
  }
  return {
    monsterMultiplier,
    monsterIncrease,
    chestMultiplier,
    chestIncrease,
    eliteCopies,
  };
}

export function prepare(
  f: Frame,
  c: Config,
  prices: Prices,
  rareChest?: RareChestStats,
) {
  const hazards: { p: Point; reason: string }[] = [];
  const buffs = f.relics.map(({ p, mods }) => {
    const all = mods.map((s) => s.toLowerCase());
    const danger = c.rules.find(
      (r) => "avoid" in r && r.avoid && all.some((m) => matches(r.patterns, m)),
    );
    if (danger || !mods.length)
      hazards.push({ p, reason: danger?.label ?? "Unresolved remnant" });
    return { p, ...modifiers(all, c.rules) };
  });
  const rareEv = rareChest?.ready ? rareChest.ex : 0;
  const targets = f.targets.flatMap(({ p, marker }) => {
    const type = kind(marker);
    if (!type) return [];
    if (type === "rareCurrency" && rareEv > 0)
      return [{ p, type, value: c.weights.monolith * rareEv, ex: rareEv }];
    const value =
      type === "rareCurrency"
        ? (c.weights.rareCurrency ?? c.weights.currency)
        : c.weights[type];
    return [{ p, type, value, ex: 0 }];
  });
  const rewards = f.stations.map((st) => {
    const choices = offers(st, f.level, prices);
    const ex = choices[0]?.ex ?? 0;
    if (ex > 0)
      targets.push({
        p: st.p,
        type: "monolith",
        value: c.weights.monolith * ex,
        ex,
      });
    return { p: st.p, offers: choices.slice(0, 5) };
  });
  const count = c.explosives
    ? f.remaining < 0
      ? c.explosives
      : Math.min(c.explosives, f.remaining)
    : f.remaining;
  return {
    start: f.detonator,
    radius: c.radius || f.radius,
    range: c.range || f.range,
    count,
    buffs,
    targets,
    hazards,
    rewards,
    started: f.started || !!f.placed.length,
    active: f.active,
  };
}
export type Model = ReturnType<typeof prepare>;
