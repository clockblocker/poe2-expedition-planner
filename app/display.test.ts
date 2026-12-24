import { expect, expectTypeOf, test } from "bun:test";
import { isAction, type Action } from "./action";
import { decodeFrame, type Display } from "./display";
import { scene } from "./screen";
import { frameQueue, smokeResult } from "../desktop/protocol";

test("only known desktop actions pass the stdin filter", () => {
  expectTypeOf<Action>().toEqualTypeOf<"quit" | "clear" | "plan" | "reload">();
  const lines = ["plan", "quitt", "", "clear", "reload", "QUIT", "quit"];
  expect(lines.filter(isAction)).toEqual(["plan", "clear", "reload", "quit"]);
});

const point = { x: 1, y: 1, z: 0 };
const frame: Display = {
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
  demo: true,
};

test("the desktop accepts only complete display frames or the hide signal", () => {
  expect(decodeFrame("null")).toBeNull();
  expect(decodeFrame(JSON.stringify(frame))).toEqual(frame);
  expect(() => decodeFrame("{")).toThrow();
  for (const change of [
    { bounds: null },
    { bounds: { ...frame.bounds, width: 0 } },
    { view: { ...frame.view, camera: [0, 1] } },
    { route: { ...frame.route, path: [{}] } },
    { rewards: [{ p: point, offers: [{}] }] },
  ])
    expect(() =>
      decodeFrame(JSON.stringify({ ...frame, ...change })),
    ).toThrow();
});

test("camera updates reuse outlines and placements rebuild them", () => {
  const first = scene(undefined, frame);
  expect(first.planned[0]).toHaveLength(72);
  const moved = scene(first, {
    ...structuredClone(frame),
    view: { ...frame.view, zoom: 2 },
  });
  expect(moved.planned).toBe(first.planned);
  expect(moved.d.view.zoom).toBe(2);
  const placed = scene(moved, { ...frame, placed: [point] });
  expect(placed.planned).toEqual([]);
  expect(placed.placed[0]).toHaveLength(72);
  const changed = scene(placed, {
    ...placed.d,
    radius: 10,
    placed: [point, { ...point, x: 12 }],
  });
  expect(changed.placed[0].length).toBeLessThan(72);
});

test("a slow renderer receives the latest frame and discards hidden updates", () => {
  const sent: number[] = [];
  const queue = frameQueue((d) => sent.push(d.remaining));
  queue.push(frame);
  expect(sent).toEqual([]);
  queue.ready();
  queue.push({ ...frame, remaining: 2 });
  queue.push({ ...frame, remaining: 3 });
  expect(sent).toEqual([1]);
  queue.ready();
  queue.push(frame);
  queue.push(null);
  queue.ready();
  expect(sent).toEqual([1, 3]);
});

test("smoke requires a rendered frame and a clean close in either order", () => {
  const exits: number[] = [];
  const replay = () => smokeResult((code) => exits.push(code));
  replay().close(0, false);
  replay().close(null, true);
  replay().verify(false);
  expect(exits).toEqual([1, 1, 1]);
  const first = replay(),
    second = replay();
  first.close(0, true);
  second.verify(true);
  expect(exits).toHaveLength(3);
  first.verify(true);
  second.close(0, true);
  expect(exits).toEqual([1, 1, 1, 0, 0]);
});
