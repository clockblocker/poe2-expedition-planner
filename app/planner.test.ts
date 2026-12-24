import { test, expect } from "bun:test";
import { Effect, Schema } from "effect";
import { decode } from "msgpackr";
import { ReadFrameSuccess } from "../build/wire";
import { defaultConfig, validate } from "./config";
import { prepare, solve, evaluate, walk, d2 } from "./planner";
import { offers } from "./prices";
import { parsePrices } from "./market";
import { followRoute, invalidatesRoute } from "./planner";
import { project, visible } from "./screen";
const raw = Schema.decodeUnknownSync(ReadFrameSuccess)(
  decode(await Bun.file("build/fixture.bin").bytes()),
);
const grid = { pitch: raw.pitch, cells: raw.terrain };
const config = await Effect.runPromise(
  validate({
    ...defaultConfig,
    rules: defaultConfig.rules.map((r) =>
      r.key === "ImmunePhysical" ? { ...r, avoid: true } : r,
    ),
  }),
);
const p = (x: number, y = 100) => ({ x, y, z: 0 });
const encounter = {
  ...raw,
  radius: 30,
  range: 87,
  stations: [],
  targets: [p(200), p(205, 105), p(140, 162)].map((p) => ({
    p,
    marker: "elitemarker.ao",
  })),
  relics: [
    {
      p: p(140),
      mods: [
        "ExpeditionRelicUpsidePackSize",
        "ExpeditionRelicUpsideItemRarityMonster",
      ],
    },
    {
      p: p(140, 160),
      mods: [
        "ExpeditionRelicDownsideImmunePhysicalDamage",
        "ExpeditionRelicUpsideLogbookQuantity",
      ],
    },
  ],
};
const model = prepare(encounter, config, {});
test("remnant bonuses apply in placement order and only once", () => {
  const boosted = evaluate(model, grid, [p(140), p(200)]);
  const late = evaluate(model, grid, [p(180), p(140)]);
  expect(boosted.score).toBeCloseTo(6 * 1.25 * 1.35);
  expect(late.score).toBe(6);
  expect(evaluate(model, grid, [p(140), p(145), p(200)]).score).toBe(
    boosted.score,
  );
  expect(evaluate(model, grid, [p(140, 160), p(200)]).path).toHaveLength(0);
  const r = solve(model, grid, config);
  expect(r.score).toBeGreaterThanOrEqual(boosted.score);
  expect(r.path.every((q) => d2(q, p(140, 160)) > 900)).toBe(true);
});
test("unreadable remnants, unknown counter and blocked terrain fail closed", () => {
  expect(
    prepare({ ...raw, relics: [{ p: p(135), mods: [] }] }, config, {})
      .hazards[0].reason,
  ).toBe("Unresolved remnant");
  expect(solve({ ...model, count: -1 }, grid, config).path).toHaveLength(0);
  expect(solve({ ...model, started: true }, grid, config).path).toHaveLength(0);
  expect(
    solve(model, { ...grid, cells: new Uint8Array(grid.cells.length) }, config)
      .path,
  ).toHaveLength(0);
  expect(walk({ pitch: 1, cells: new Uint8Array([0x10]) }, 0, 0)).toBe(false);
  expect(walk({ pitch: 1, cells: new Uint8Array([0x10]) }, 1, 0)).toBe(true);
  expect(evaluate(model, grid, [p(200)]).path).toHaveLength(0);
});
test("market quotes change route choice and cannot be counted twice", () => {
  const f = {
    ...encounter,
    remaining: 5,
    stations: [{ ...raw.stations[0], p: p(320) }],
  };
  const m = prepare(f, config, { "perfect jeweller's orb": 222 });
  const result = solve(m, grid, config);
  expect(result.ex).toBe(222);
  expect(evaluate(m, grid, result.path).score).toBeCloseTo(result.score);
  expect(solve(prepare(f, config, {}), grid, config).ex).toBe(0);
});
test("poe.ninja rates, reward stack counts, rune positions and unpriced rewards", async () => {
  const prices = await Effect.runPromise(
    parsePrices({
      core: { primary: "divine", rates: { exalted: 200 } },
      items: [{ id: "divine", name: "Divine Orb" }],
      lines: [{ id: "divine", primaryValue: 1 }],
    }),
  );
  const best = offers(raw.stations[0], 82, prices)[0];
  expect(best.count).toBe(10);
  expect(best.ex).toBe(2000);
  expect(
    offers(
      {
        ...raw.stations[0],
        unique: false,
        slot: 0,
        rune: "Prismatic",
        holes: 5,
      },
      82,
      { "perfect jeweller's orb": 222 },
    )[0].ex,
  ).toBe(222);
  expect(
    offers(
      {
        ...raw.stations[0],
        unique: false,
        slot: 5,
        rune: "Prismatic",
        holes: 5,
      },
      82,
      prices,
    ),
  ).toHaveLength(0);
  expect(offers(raw.stations[0], 82, {})[0].ex).toBe(0);
  const missing = await Effect.runPromise(
    Effect.flip(parsePrices({ core: { primary: "chaos" }, lines: [] })),
  );
  expect(missing._tag).toBe("MissingExchangeRate");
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
test("settings validate overrides and preserve a verified lower counter", async () => {
  const invalid = await Effect.runPromise(
    Effect.flip(validate({ ...config, seconds: -1 })),
  );
  expect(invalid._tag).toBe("SchemaError");
  expect(prepare(raw, { ...config, explosives: 5 }, {}).count).toBe(3);
  expect(
    prepare({ ...raw, remaining: -1 }, { ...config, explosives: 5 }, {}).count,
  ).toBe(5);
});

test("no overlay outside an active encounter in the foreground game", () => {
  const bounds = { x: 0, y: 0, width: 1280, height: 800 };
  expect(visible(raw, bounds)).toBe(true);
  expect(visible(raw, null)).toBe(false);
  expect(visible({ ...raw, active: false }, bounds)).toBe(false);
  expect(
    visible({ ...raw, view: { ...raw.view, map_open: false } }, bounds),
  ).toBe(false);
});
test("matching a nearby placement still requires enough explosives and a reachable next step", () => {
  const started = { ...model, started: true, count: 1 };
  const route = evaluate(model, grid, [p(140), p(227)]);
  expect(route.path).toHaveLength(2);
  expect(followRoute(started, grid, route, [p(140)]).path).toHaveLength(2);
  expect(followRoute(started, grid, route, [p(139)]).path).toHaveLength(0);
  expect(
    followRoute({ ...started, count: 0 }, grid, route, [p(140)]).path,
  ).toHaveLength(0);
  expect(followRoute(started, grid, route, [p(227)]).path).toHaveLength(0);
  expect(followRoute(started, grid, route, []).path).toHaveLength(0);
});

test("new danger invalidates a plan while ordinary placement keeps it visible", () => {
  expect(invalidatesRoute(model, { ...model, started: true, count: 1 })).toBe(
    false,
  );
  expect(
    invalidatesRoute(model, {
      ...model,
      hazards: [...model.hazards, { p: p(185), reason: "Unresolved remnant" }],
    }),
  ).toBe(true);
  expect(invalidatesRoute(model, { ...model, range: model.range + 5 })).toBe(
    true,
  );
});
