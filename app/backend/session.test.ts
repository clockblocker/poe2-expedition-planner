import { expect, test } from "bun:test";
import { Effect, Layer, Logger, Ref, Schema } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { defaultConfig } from "../contracts/config";
import { solve } from "../planner/solver";
import { memoryFiles } from "../testing/files";
import { frame } from "../testing/fixture";
import { loadConfig } from "./platform/settings";
import { makeSession, visible } from "./session";

const json = Schema.fromJsonString(Schema.Unknown);
const encode = Schema.encodeEffect(json);
const rect = { x: 0, y: 0, width: 1280, height: 800 };

const noNetwork = Layer.succeed(HttpClient.HttpClient)(
  HttpClient.make(() => Effect.die("unexpected request")),
);

const refresh = { ...frame, terrain: new Uint8Array(), pitch: 0 };
const placing = { ...refresh, started: true, remaining: 2 };
// Run the fixture solver in the test fiber. The offscreen replay covers the
// real Worker boundary without making every transition test wait on a worker.
const fixtureSession = makeSession(true, ({ model, grid, config }) =>
  Effect.sync(() => solve(model, grid, config)),
);
const replay = Effect.gen(function* () {
  const session = yield* fixtureSession;
  yield* session.update(frame);
  yield* Effect.yieldNow;
  const ready = yield* session.display(frame, rect);
  expect(ready?.route.path).toHaveLength(3);
  const step = Effect.fnUntraced(function* (next: typeof frame) {
    yield* session.update(next);
    return (yield* session.display(next, rect))!;
  });
  return { step, path: ready!.route.path };
});

for (const [reason, change] of Object.entries({
  "new target": {
    targets: [...frame.targets, { marker: "boss", p: frame.detonator }],
  },
  "removed target": { targets: frame.targets.slice(1) },
  "changed bonus": { relics: frame.relics.slice(1) },
  "replacement terrain": {
    pitch: frame.pitch,
    terrain: new Uint8Array(frame.terrain.length),
  },
  "off-route placement": { ...placing, placed: [{ x: 30, y: 100, z: 0 }] },
})) {
  test("invalidates a route after " + reason, () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { step } = yield* replay;
        expect(
          (yield* step({ ...refresh, ...change })).route.path,
        ).toHaveLength(0);
      }).pipe(
        Effect.scoped,
        Effect.provide(Layer.mergeAll(memoryFiles(new Map()), noNetwork)),
      ),
    ),
  );
}

test("follow actual placements once each and discard stale rewards during placement", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const { step, path } = yield* replay;
      expect((yield* step(refresh)).route.path).toEqual(path);
      const first = { ...path[0], x: path[0].x + 1 };
      const one = { ...placing, placed: [first] };
      expect((yield* step(one)).route.path[0]).toEqual(first);
      const two = { ...placing, placed: [path[1], first], remaining: 1 };
      expect((yield* step(two)).route.path).toEqual([first, path[1], path[2]]);
      expect((yield* step({ ...two, stations: [] })).route.ex).toBe(0);
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(memoryFiles(new Map()), noNetwork)),
    ),
  ));

test("a newly discovered target invalidates a completed empty search", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const session = yield* fixtureSession;
      yield* session.update({ ...frame, stations: [], targets: [] });
      yield* Effect.yieldNow;
      const view = session.display(frame, rect);
      const empty = yield* view;
      expect(empty?.status).toBe("No valid targets");
      yield* session.update(refresh);
      expect((yield* view)?.status).toBe("Encounter changed - press F5");
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(memoryFiles(new Map()), noNetwork)),
    ),
  ));

test("changes during search cancel the current solve before publishing a route", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const stopped = yield* Ref.make(false);
      const session = yield* makeSession(true, () =>
        Effect.never.pipe(Effect.ensuring(Ref.set(stopped, true))),
      );
      yield* session.update(frame);
      yield* Effect.yieldNow;
      expect((yield* session.display(frame, rect))?.status).toBe("Calculating");
      yield* session.update({ ...refresh, targets: [] });
      expect(yield* Ref.get(stopped)).toBe(true);
      expect((yield* session.display(frame, rect))?.route.path).toHaveLength(0);
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(memoryFiles(new Map()), noNetwork)),
    ),
  ));

test("bad settings keep the current encounter, a reload uses the existing grid, and an area change discards it", async () => {
  const files = new Map<string, string>();
  await Effect.runPromise(
    Effect.gen(function* () {
      expect(yield* loadConfig).toEqual(defaultConfig);
      expect(files.has("settings.json")).toBe(true);
      const settings = { ...defaultConfig, online: false };
      files.set("settings.json", yield* encode(settings));
      const session = yield* makeSession(false);
      yield* session.update(frame);
      files.set("settings.json", "{");
      expect(yield* session.reload).toBe(false);
      expect((yield* session.display(frame, rect))?.status).toBe(
        "Invalid settings",
      );
      files.set("settings.json", yield* encode({ ...settings, explosives: 1 }));
      expect(yield* session.reload).toBe(true);
      const next = { ...frame, terrain: new Uint8Array() };
      yield* session.update(next);
      const view = yield* session.display(next, rect);
      expect(view?.remaining).toBe(1);
      expect(view?.status).toBe("Ready");
      const moved = { ...next, area: frame.area + 1 };
      yield* session.update(moved);
      expect((yield* session.display(moved, rect))?.status).toBe(
        "Waiting for terrain",
      );
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(memoryFiles(files), noNetwork, Logger.layer([])),
      ),
    ),
  );
});

test("post-detonation rare currency chest drops feed into subsequent route EV once threshold is met", async () => {
  const files = new Map<string, string>();
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(1000);
      files.set(
        "settings.json",
        yield* encode({
          ...defaultConfig,
          online: false,
          rareCurrencyMinSamples: 1,
          prices: { "chaos orb": 15 },
        }),
      );
      const session = yield* makeSession(false, ({ model, grid, config }) =>
        Effect.sync(() => solve(model, grid, config)),
      );
      const chest = {
        id: 50,
        p: { x: 140, y: 100, z: 0 },
        kind: "Currency2Logbook",
        rarity: 2,
        opened: false,
      };
      // Post-detonation frames have active: false, yet still record opened rare currency chests.
      yield* session.update({
        ...refresh,
        active: false,
        chests: [chest],
        drops: [],
      });
      yield* TestClock.adjust("1 second");
      yield* session.update({
        ...refresh,
        active: false,
        chests: [{ ...chest, opened: true }],
        drops: [
          {
            id: 7,
            p: { x: 142, y: 100, z: 0 },
            name: "Chaos Orb",
            count: 2,
          },
        ],
      });
      yield* TestClock.adjust("3 seconds");
      yield* session.update({ ...refresh, active: false, chests: [], drops: [] });

      // Next encounter includes a rare currency chest marker and should price it at 30 ex.
      const nextEncounter = {
        ...frame,
        area: frame.area + 1,
        relics: [],
        stations: [],
        targets: [
          { p: { x: 140, y: 100, z: 0 }, marker: "RewardChestCurrencyRare" },
        ],
      };
      yield* session.update(nextEncounter);
      yield* session.plan;
      yield* Effect.yieldNow;
      const view = yield* session.display(nextEncounter, rect);
      expect(view?.rareChest).toEqual({
        samples: 1,
        minSamples: 1,
        ready: true,
        ex: 30,
      });
      expect(view?.route.ex).toBe(30);
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          memoryFiles(files),
          noNetwork,
          TestClock.layer(),
          Logger.layer([]),
        ),
      ),
    ),
  );
});

test("no overlay outside an active encounter in the foreground game", () => {
  const bounds = { x: 0, y: 0, width: 1280, height: 800 };
  expect(visible(frame, bounds)).toBe(true);
  expect(visible(frame, null)).toBe(false);
  expect(visible({ ...frame, active: false }, bounds)).toBe(false);
  expect(
    visible({ ...frame, view: { ...frame.view, map_open: false } }, bounds),
  ).toBe(false);
});
