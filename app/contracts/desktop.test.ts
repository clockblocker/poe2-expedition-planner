import { expect, expectTypeOf, test } from "bun:test";
import { frameQueue, smokeResult } from "../../desktop/protocol";
import { display as frame } from "../testing/display";
import { isAction, type Action } from "./action";
import { decodeFrame } from "./display";

test("only known desktop actions pass the stdin filter", () => {
  expectTypeOf<Action>().toEqualTypeOf<"quit" | "clear" | "plan" | "reload">();
  const lines = ["plan", "quitt", "", "clear", "reload", "QUIT", "quit"];
  expect(lines.filter(isAction)).toEqual(["plan", "clear", "reload", "quit"]);
});

test("the desktop accepts only complete display frames or the hide signal", () => {
  expect(decodeFrame("null")).toBeNull();
  expect(decodeFrame(JSON.stringify(frame))).toEqual(frame);
  expect(() => decodeFrame("{")).toThrow();
  for (const change of [
    { bounds: null },
    { bounds: { ...frame.bounds, width: 0 } },
    { view: { ...frame.view, camera: [0, 1] } },
    { route: { ...frame.route, path: [{}] } },
    { rewards: [{ p: frame.start, offers: [{}] }] },
  ])
    expect(() =>
      decodeFrame(JSON.stringify({ ...frame, ...change })),
    ).toThrow();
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
