import type { Display } from "../contracts/display";

const point = { x: 1, y: 1, z: 0 };
export const display: Display = {
  bounds: { x: -100, y: 0, width: 1280, height: 800 },
  view: {
    camera: [],
    player: point,
    map_open: true,
    zoom: 1,
    shift_x: 0,
    shift_y: 0,
  },
  unit: 1,
  status: "Ready",
  market: "Manual",
  remaining: 1,
  radius: 22,
  range: 85,
  start: point,
  route: { path: [point], ex: 5, score: 10 },
  placed: [],
  rewards: [],
  hazards: [],
  rareChest: { samples: 0, minSamples: 30, ready: false, ex: 0 },
  demo: true,
};
