import { expect, test } from "bun:test";
import { Effect } from "effect";
import { defaultConfig, validate } from "../contracts/config";
import { frame as raw, p } from "../testing/fixture";
import { prepare } from "./model";
import { followRoute, invalidatesRoute } from "./progress";
import { d2, evaluate, solve, walk } from "./solver";

const grid = { pitch: raw.pitch, cells: raw.terrain };
const config = await Effect.runPromise(
  validate({
    ...defaultConfig,
    rules: defaultConfig.rules.map((r) =>
      r.key === "ImmunePhysical" ? { ...r, avoid: true } : r,
    ),
  }),
);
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

test("rare currency chest markers use empirical EV once sample threshold is met", () => {
  const f = {
    ...encounter,
    remaining: 2,
    relics: [],
    targets: [{ p: p(140), marker: "RewardChestCurrencyRare" }],
  };
  const collecting = prepare(f, config, {}, {
    samples: 10,
    minSamples: 30,
    ready: false,
    ex: 18,
  });
  expect(evaluate(collecting, grid, [p(140)]).ex).toBe(0);
  expect(evaluate(collecting, grid, [p(140)]).score).toBe(
    config.weights.rareCurrency,
  );

  const ready = prepare(f, config, {}, {
    samples: 30,
    minSamples: 30,
    ready: true,
    ex: 18,
  });
  const route = evaluate(ready, grid, [p(140)]);
  expect(route.ex).toBe(18);
  expect(route.score).toBeCloseTo(config.weights.monolith * 18);
});

test("settings remain compatible with older files missing rareCurrency options", async () => {
  const { rareCurrency: _, ...legacyWeights } = defaultConfig.weights;
  const { rareCurrencyMinSamples: __, ...legacy } = defaultConfig;
  const decoded = await Effect.runPromise(
    validate({ ...legacy, weights: legacyWeights }),
  );
  expect(decoded.rareCurrencyMinSamples).toBeUndefined();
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
