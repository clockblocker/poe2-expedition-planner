import type { Point, View } from "./contract";
import type { Display } from "./display";
export type { Display } from "./display";
const segments = 72;
const ring = Array.from({ length: segments }, (_, i) => {
  const angle = (i * 2 * Math.PI) / segments;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

function outlines(points: readonly Point[], radius: number) {
  return points.map((center, i) => {
    const vertices = ring.map((p) => ({
      x: center.x + radius * p.x,
      y: center.y + radius * p.y,
      z: center.z,
    }));
    const inside = (a: Point, b: Point) =>
      (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < radius ** 2;
    return vertices.flatMap((a, k) => {
      const b = vertices[(k + 1) % segments];
      return points.some(
        (other, j) => i !== j && inside(a, other) && inside(b, other),
      )
        ? []
        : [{ a, b }];
    });
  });
}

function samePoints(a: readonly Point[], b: readonly Point[]) {
  return (
    a.length === b.length &&
    a.every((p, i) => p.x === b[i].x && p.y === b[i].y && p.z === b[i].z)
  );
}

export type Scene = {
  d: Display;
  planned: ReturnType<typeof outlines>;
  placed: ReturnType<typeof outlines>;
};

// IPC creates new arrays on every camera frame. Only rebuild the world-space
// outlines when a placement, the route or the blast radius actually changes.
export function scene(previous: Scene | undefined, d: Display): Scene {
  if (
    previous &&
    previous.d.radius === d.radius &&
    samePoints(previous.d.route.path, d.route.path) &&
    samePoints(previous.d.placed, d.placed)
  )
    return { ...previous, d };
  return {
    d,
    planned: outlines(d.route.path.slice(d.placed.length), d.radius),
    placed: outlines(d.placed, d.radius),
  };
}

export function project(
  p: Point,
  v: View,
  unit: number,
  w: number,
  h: number,
  map: boolean,
) {
  if (map) {
    const a = (38.7 * Math.PI) / 180,
      k = (v.zoom * h) / 677,
      dx = p.x - v.player.x,
      dy = p.y - v.player.y;
    return {
      x: w / 2 + v.shift_x + k * (dx - dy) * Math.cos(a),
      y: h / 2 + v.shift_y - 20 - k * (dx + dy) * Math.sin(a),
    };
  }
  const m = v.camera,
    x = p.x * unit,
    y = p.y * unit;
  const cw = x * m[3] + y * m[7] + p.z * m[11] + m[15];
  if (!(cw > 0.0001)) return null;
  const sx =
    w * (0.5 + (0.5 * (x * m[0] + y * m[4] + p.z * m[8] + m[12])) / cw);
  const sy =
    h * (0.5 - (0.5 * (x * m[1] + y * m[5] + p.z * m[9] + m[13])) / cw);
  return Number.isFinite(sx) && Number.isFinite(sy) ? { x: sx, y: sy } : null;
}

export function visible(
  frame: { active: boolean; view: View },
  rect: Display["bounds"] | null,
): rect is Display["bounds"] {
  return (
    !!rect &&
    frame.active &&
    (frame.view.map_open || frame.view.camera.length === 16)
  );
}
