import { Equal } from "effect";
import type { Frame, Point } from "./contract";
import type { Config } from "./config";
import { offers, type Prices } from "./prices";

export const d2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const categories: Record<string, string> = {
  elitemarker: "runic",
  monstermarker: "normal",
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

export function prepare(f: Frame, c: Config, prices: Prices) {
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
  const targets = f.targets.flatMap(({ p, marker }) => {
    const type = kind(marker);
    return type ? [{ p, type, value: c.weights[type], ex: 0 }] : [];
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
export type Grid = { pitch: number; cells: Uint8Array };
export type Route = { path: Point[]; score: number; ex: number };
export const empty = (): Route => ({ path: [], score: 0, ex: 0 });
function init(m: Model) {
  return {
    ...empty(),
    hit: new Uint8Array(m.buffs.length + m.targets.length),
    monsterMultiplier: 1,
    monsterIncrease: 0,
    chestMultiplier: 1,
    chestIncrease: 0,
    eliteCopies: 1,
    rank: 0,
  };
}
type State = ReturnType<typeof init>;
export function walk(g: Grid, x: number, y: number) {
  if (!(
    g.pitch > 0 &&
    x >= 0 &&
    y >= 0 &&
    x < g.pitch * 2 &&
    y < g.cells.length / g.pitch
  ))
    return false;
  return !!(
    (g.cells[Math.floor(y) * g.pitch + (x >> 1)] >> ((x & 1) * 4)) &
    15
  );
}
function targetValue(target: Model["targets"][number], state: State) {
  const { type, value } = target;
  if (type === "monolith") return value;
  if (["runic", "boss", "cave", "normal"].includes(type)) {
    const copies = type === "normal" ? 1 : state.eliteCopies;
    return (
      value * (state.monsterMultiplier * (1 + state.monsterIncrease) * copies)
    );
  }
  return value * (state.chestMultiplier * (1 + state.chestIncrease));
}

function canPlace(m: Model, g: Grid, s: State, p: Point) {
  const prev = s.path.at(-1) ?? m.start,
    dist = d2(prev, p),
    r2 = m.radius ** 2;
  if (
    dist < 1 ||
    dist > m.range ** 2 ||
    !walk(g, p.x, p.y) ||
    !walk(g, (prev.x + p.x) / 2, (prev.y + p.y) / 2)
  )
    return false;
  if (Math.abs(m.start.x - p.x) <= 6 && Math.abs(m.start.y - p.y) <= 6)
    return false;
  if (
    s.path.some((q) => d2(q, p) < 1) ||
    m.hazards.some((h) => d2(h.p, p) <= r2)
  )
    return false;
  return true;
}

function extend(m: Model, g: Grid, s: State, p: Point) {
  if (!canPlace(m, g, s, p)) return;
  const r2 = m.radius ** 2;
  const n = { ...s, hit: s.hit.slice() };
  let nearest = d2(p, m.start),
    z = m.start.z;
  // Apply each remnant once, before scoring loot from the same blast.
  for (let i = 0; i < m.buffs.length; i++) {
    const b = m.buffs[i],
      d = d2(b.p, p);
    if (d < nearest) {
      nearest = d;
      z = b.p.z;
    }
    if (s.hit[i] || d > r2) continue;
    n.hit[i] = 1;
    n.monsterMultiplier *= b.monsterMultiplier;
    n.monsterIncrease += b.monsterIncrease;
    n.chestMultiplier *= b.chestMultiplier;
    n.chestIncrease += b.chestIncrease;
    n.eliteCopies *= b.eliteCopies;
  }
  let potential = 0;
  for (let j = 0; j < m.targets.length; j++) {
    const t = m.targets[j],
      d = d2(p, t.p),
      i = m.buffs.length + j;
    if (d < nearest) {
      nearest = d;
      z = t.p.z;
    }
    if (s.hit[i]) continue;
    const value = targetValue(t, n);
    if (d > r2) {
      const distance = Math.sqrt(d);
      if (distance - m.radius <= m.range * (m.count - s.path.length - 1))
        potential = Math.max(potential, value / (1 + distance / m.range));
      continue;
    }
    n.hit[i] = 1;
    n.score += value;
    n.ex += t.ex;
  }
  n.path = [...s.path, { ...p, z }];
  n.rank = n.score + potential;
  return n;
}
export function evaluate(m: Model, g: Grid, path: Point[]): Route {
  if (!m.active || m.started || path.length > m.count) return empty();
  let s = init(m);
  for (const p of path) {
    const n = extend(m, g, s, p);
    if (!n) return empty();
    s = n;
  }
  return { path: s.path, score: s.score, ex: s.ex };
}
const byRank = (a: State, b: State) => b.rank - a.rank;
function distinctRoutes(next: State[], limit: number) {
  next.sort(byRank);
  const beam: State[] = [];
  const cells = new Set<string>();
  for (const n of next) {
    const p = n.path.at(-1)!,
      key = Math.floor(p.x / 5) + ":" + Math.floor(p.y / 5);
    if (cells.has(key)) continue;
    cells.add(key);
    beam.push(n);
    if (beam.length >= limit) break;
  }
  return beam;
}

function expand(
  m: Model,
  g: Grid,
  s: State,
  deadline: number,
  visit: (candidate: State) => void,
) {
  const prev = s.path.at(-1) ?? m.start,
    seen = new Set<number>();
  function tryPoint(x: number, y: number) {
    x = Math.round(x);
    y = Math.round(y);
    const key = x + y * 2 * g.pitch;
    if (seen.has(key) || !walk(g, x, y)) return;
    seen.add(key);
    const n = extend(m, g, s, { x, y, z: 0 });
    if (!n) return;
    visit(n);
  }
  function aim(q: Point) {
    const d = Math.sqrt(d2(q, prev));
    if (d < 1) return;
    for (const reach of [d, Math.max(1, d - m.radius * 0.85)]) {
      const k = Math.min(m.range - 0.8, reach) / d;
      tryPoint(prev.x + (q.x - prev.x) * k, prev.y + (q.y - prev.y) * k);
    }
  }
  for (let j = 0; j < m.targets.length; j++) {
    if (performance.now() > deadline) return false;
    if (!s.hit[j + m.buffs.length]) aim(m.targets[j].p);
  }
  for (let j = 0; j < m.buffs.length; j++) if (!s.hit[j]) aim(m.buffs[j].p);
  for (let j = 0; j < 24; j++)
    for (const extent of [0.45, 0.97]) {
      const a = (j * Math.PI) / 12;
      tryPoint(
        prev.x + Math.cos(a) * extent * m.range,
        prev.y + Math.sin(a) * extent * m.range,
      );
    }
  return true;
}

// Bounded beam search. Preserve spatially distinct routes and allow empty
// intermediate placements as stepping stones to distant valuable targets.
export function solve(m: Model, g: Grid, c: Config): Route {
  if (!m.active || m.started || m.count <= 0 || !m.targets.length || !g.pitch)
    return empty();
  const end = performance.now() + c.seconds * 1000;
  let beam = [init(m)],
    best = empty();
  for (let i = 0; i < m.count && beam.length; i++) {
    const next: State[] = [];
    function keep(n: State) {
      if (n.score > best.score)
        best = { score: n.score, path: n.path, ex: n.ex };
      next.push(n);
      if (next.length >= c.beam * 8) {
        next.sort(byRank);
        next.length = c.beam * 2;
      }
    }
    for (const s of beam) {
      if (!expand(m, g, s, end, keep)) return best;
    }
    beam = distinctRoutes(next, c.beam);
  }
  return best;
}

export function invalidatesRoute(previous: Model, next: Model) {
  return (
    (!next.started && (previous.started || next.count !== previous.count)) ||
    next.radius !== previous.radius ||
    next.range !== previous.range ||
    !Equal.equals(previous.start, next.start) ||
    !Equal.equals(previous.hazards, next.hazards) ||
    !Equal.equals(previous.buffs, next.buffs) ||
    !Equal.equals(previous.targets, next.targets) ||
    !Equal.equals(previous.rewards, next.rewards)
  );
}

const placementTolerance = 5;

// Entity traversal order need not match placement order. Match only a prefix,
// consuming each explosive once, and recheck reach and score from actual points.
export function followRoute(
  model: Model,
  grid: Grid,
  route: Route,
  placed: readonly Point[],
): Route {
  if (
    !placed.length ||
    placed.length > route.path.length ||
    (model.count >= 0 && route.path.length - placed.length > model.count)
  )
    return empty();
  const unused = [...placed];
  const path = [...route.path];
  for (let i = 0; i < placed.length; i++) {
    let closest = 0;
    for (let j = 1; j < unused.length; j++)
      if (d2(path[i], unused[j]) < d2(path[i], unused[closest])) closest = j;
    if (d2(path[i], unused[closest]) > placementTolerance ** 2) return empty();
    path[i] = unused.splice(closest, 1)[0];
  }
  const checked = evaluate(
    { ...model, started: false, count: path.length },
    grid,
    path,
  );
  return checked.path.length ? { ...checked, path } : empty();
}
