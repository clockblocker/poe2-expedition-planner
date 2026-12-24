import type { Config } from "../contracts/config";
import type { Point } from "../contracts/frame";
import type { Model } from "./model";

export const d2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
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
