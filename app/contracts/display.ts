import { Schema as S } from "effect";
import { ReadFrameSuccess } from "../../build/wire";

const frame = ReadFrameSuccess.fields;
const point = frame.detonator;
const positive = S.Finite.check(S.isGreaterThan(0));
const dimension = S.Int.check(S.isBetween({ minimum: 1, maximum: 65536 }));
const offer = S.Struct({
  name: S.String,
  count: S.Int.check(S.isGreaterThan(0)),
  runes: S.Array(S.String),
  ex: S.Finite,
});

// The Electron boundary uses only the display subset of the native contract.
export const Display = S.Struct({
  bounds: S.Struct({ x: S.Int, y: S.Int, width: dimension, height: dimension }),
  view: frame.view.check(
    S.makeFilter(
      (v) =>
        v.camera.length === 16 ||
        (v.map_open && !v.camera.length) ||
        "Invalid camera",
    ),
  ),
  unit: positive,
  status: S.String,
  market: S.String,
  remaining: frame.remaining,
  radius: positive,
  range: positive,
  start: point,
  route: S.Struct({ path: S.Array(point), score: S.Finite, ex: S.Finite }),
  placed: frame.placed,
  rewards: S.Array(S.Struct({ p: point, offers: S.Array(offer) })),
  hazards: S.Array(S.Struct({ p: point, reason: S.String })),
  rareChest: S.Struct({
    samples: S.Int,
    minSamples: S.Int,
    ready: S.Boolean,
    ex: S.Finite,
  }),
  demo: S.Boolean,
});
export type Display = typeof Display.Type;
export const decodeFrame = S.decodeUnknownSync(
  S.fromJsonString(S.NullOr(Display)),
);
export interface OverlayBridge {
  listen: (callback: (frame: Display) => void) => () => void;
  ready: () => void;
}
