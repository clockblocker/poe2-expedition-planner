import type { Point, View } from "../build/wire";
import type { Model, Route } from "./planner";
export type Display = {
  bounds: { x: number; y: number; width: number; height: number } | null;
  view: View;
  unit: number;
  status: string;
  market: string;
  remaining: number;
  radius: number;
  range: number;
  start: Point;
  route: Route;
  placed: readonly Point[];
  rewards: Model["rewards"];
  hazards: Model["hazards"];
  demo: boolean;
};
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
  rect: Display["bounds"],
): rect is NonNullable<Display["bounds"]> {
  return (
    !!rect &&
    frame.active &&
    (frame.view.map_open || frame.view.camera.length === 16)
  );
}
