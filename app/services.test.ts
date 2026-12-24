import { expect, test } from "bun:test";
import { Effect, FileSystem, Layer, Logger, Ref, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { defaultConfig, loadConfig } from "./config";
import { makeMarket } from "./market";
import { StashOverview } from "../ninja/generated";
import { makeSearch } from "./search";
import { makeSession } from "./session";
import { prepare, solve } from "./planner";
import { serialization } from "./reader";
import { ReadFrameSuccess } from "../build/wire";

const [fixture] = serialization
  .makeUnsafe()
  .decode(await Bun.file("build/fixture.bin").bytes());
const frame = Schema.decodeUnknownSync(ReadFrameSuccess)(fixture);
const json = Schema.fromJsonString(Schema.Unknown);
const encode = Schema.encodeEffect(json);
const rect = { x: 0, y: 0, width: 1280, height: 800 };

function memoryFiles(files: Map<string, string>) {
  return FileSystem.layerNoop({
    exists: (path) => Effect.succeed(files.has(path)),
    readFileString: (path) => Effect.succeed(files.get(path)!),
    makeTempFileScoped: () => Effect.succeed("tmp"),
    writeFileString: (path, text) =>
      Effect.sync(() => {
        files.set(path, text);
      }),
    rename: (from, to) =>
      Effect.sync(() => {
        files.set(to, files.get(from)!);
        files.delete(from);
      }),
  });
}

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

test("a new plan interrupts its predecessor, and closing the scope stops the last job", async () => {
  const input = {
    config: defaultConfig,
    model: prepare(frame, defaultConfig, {}),
    grid: { pitch: frame.pitch, cells: frame.terrain },
  };
  const stopped = await Effect.runPromise(
    Effect.gen(function* () {
      const count = yield* Ref.make(0);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const search = yield* makeSearch(() =>
            Effect.never.pipe(Effect.ensuring(Ref.update(count, (n) => n + 1))),
          );
          yield* search.start(input);
          yield* Effect.yieldNow;
          yield* search.start(input);
          yield* Effect.yieldNow;
          expect(yield* Ref.get(count)).toBe(1);
          expect((yield* search.read).phase).toBe("Running");
        }),
      );
      return yield* Ref.get(count);
    }),
  );
  expect(stopped).toBe(2);
});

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

test("pricing respects the cache, retries after offline responses and merges partial results", async () => {
  const file = "prices-cache.json";
  const files = new Map<string, string>();
  let requests = 0;
  let phase = "seed";
  const client = HttpClient.make((request, url) => {
    requests++;
    const type = url.searchParams.get("type");
    const ok = phase === "seed" || (phase !== "offline" && type === "Currency");
    const name =
      phase === "seed" ? (type === "Currency" ? "removed" : "old") : "new";
    const primaryValue = phase === "seed" ? 3 : 7;
    const response = ok
      ? Response.json({
          core: { primary: "exalted" },
          ...(url.pathname.includes("/exchange/")
            ? {
                items: [{ id: name, name }],
                lines: phase === "empty" ? [] : [{ id: name, primaryValue }],
              }
            : { lines: [{ id: 1, name, primaryValue }] }),
        })
      : new Response(null, { status: 503 });
    return Effect.succeed(HttpClientResponse.fromWeb(request, response));
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(1000);
      const market = yield* makeMarket;
      yield* market.select("A", true);
      yield* TestClock.adjust("1 second");
      expect((yield* market.read).status).toBe("Live");
      expect(requests).toBe(13);
      yield* market.reset;
      requests = 0;
      phase = "offline";
      yield* market.select("A", true);
      yield* TestClock.adjust("14 minutes");
      expect((yield* market.read).status).toBe("Cached");
      expect(requests).toBe(0);
      yield* TestClock.adjust("1 minute");
      expect((yield* market.read).status).toBe("Offline / cached");
      expect(requests).toBe(13);
      phase = "partial";
      yield* TestClock.adjust("1 minute");
      const book = yield* market.read;
      expect(book.status).toBe("Partial");
      expect(book.prices).toEqual({ old: 3, new: 7, "exalted orb": 1 });
      expect(yield* Schema.decodeEffect(json)(files.get(file)!)).toMatchObject({
        categories: {
          Currency: { prices: { new: 7 }, fetched: 961000 },
          Runes: { fetched: 1000 },
        },
      });
      expect(files.has("tmp")).toBe(false);
      expect(requests).toBe(26);
      yield* market.reset;
      yield* market.select("A", true);
      yield* TestClock.adjust("1 second");
      expect((yield* market.read).prices).toEqual(book.prices);
      expect(requests).toBe(38); // Only the 12 failed categories are due again.
      yield* TestClock.adjust("44 minutes");
      expect((yield* market.read).prices).toEqual({ new: 7, "exalted orb": 1 });
      phase = "empty";
      yield* TestClock.adjust("1 minute");
      expect((yield* market.read).prices.new).toBeUndefined();
      const before = requests;
      yield* market.select("B", false);
      yield* TestClock.adjust("16 minutes");
      expect(requests).toBe(before);
      expect((yield* market.read).prices).toEqual({});
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(HttpClient.HttpClient)(client),
          memoryFiles(files),
          TestClock.layer(),
        ),
      ),
    ),
  );
});

test("switching leagues cancels in-flight requests before publishing new quotes", async () => {
  let inFlight = 0;
  const client = HttpClient.make((request, url) => {
    if (url.searchParams.get("league") === "Old") {
      return Effect.acquireUseRelease(
        Effect.sync(() => {
          inFlight++;
        }),
        () => Effect.never,
        () =>
          Effect.sync(() => {
            inFlight--;
          }),
      );
    }
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        Response.json({
          core: { primary: "exalted" },
          ...(url.pathname.includes("/exchange/")
            ? {
                items: [{ id: "new", name: "New" }],
                lines: [{ id: "new", primaryValue: 4 }],
              }
            : { lines: [{ id: 1, name: "New", primaryValue: 4 }] }),
        }),
      ),
    );
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const market = yield* makeMarket;
      yield* market.select("Old", true);
      yield* TestClock.adjust("1 second");
      expect(inFlight).toBe(3);
      yield* market.select("New", true);
      expect(inFlight).toBe(0);
      yield* TestClock.adjust("1 second");
      expect(yield* market.read).toMatchObject({
        league: "New",
        status: "Live",
        prices: { new: 4 },
      });
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(HttpClient.HttpClient)(client),
          memoryFiles(new Map()),
          TestClock.layer(),
        ),
      ),
    ),
  );
});

test("price schemas reject non-finite numbers", async () => {
  const error = await Effect.runPromise(
    Effect.flip(
      Schema.decodeEffect(StashOverview)({
        core: { primary: "exalted" },
        lines: [{ id: 1, name: "Orb", primaryValue: Infinity }],
      }),
    ),
  );
  expect(error._tag).toBe("SchemaError");
});
