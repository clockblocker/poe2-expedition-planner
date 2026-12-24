import { expect, test } from "bun:test";
import { display as frame } from "../testing/display";
import { frame as raw, p } from "../testing/fixture";
import { project, scene } from "./screen";

const point = frame.start;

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

test("projection respects map center, camera and negative clip depth", () => {
  expect(
    project(raw.view.player, raw.view, raw.world_scale, 1000, 800, true),
  ).toEqual({ x: 500, y: 380 });
  const view = {
    ...raw.view,
    camera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  };
  expect(project(p(0.5, 0), view, 1, 1000, 800, false)).toEqual({
    x: 750,
    y: 400,
  });
  view.camera[15] = -1;
  expect(project(p(0.5, 0), view, 1, 1000, 800, false)).toBeNull();
});
