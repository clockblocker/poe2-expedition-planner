import { Effect } from "effect";
import {
  defaultConfig,
  minChestSamples,
  type Config,
} from "../contracts/config";
import type { Display } from "../contracts/display";
import type { Frame } from "../contracts/frame";
import { makeChestTracker, type RareChestStats } from "../market/chests";
import { key, type Prices } from "../market/prices";
import { demoBook, makeMarket, type Book } from "../market/quotes";
import { prepare, type Model } from "../planner/model";
import { followRoute, invalidatesRoute } from "../planner/progress";
import type { Grid, Route } from "../planner/solver";
import { makeSearch, type Solver } from "../planner/worker/search";
import { loadConfig } from "./platform/settings";

export function visible(
  frame: Pick<Frame, "active" | "view">,
  rect: Display["bounds"] | null,
): rect is Display["bounds"] {
  return (
    !!rect &&
    frame.active &&
    (frame.view.map_open || frame.view.camera.length === 16)
  );
}

function blockedReason(model: Model, grid: Grid) {
  if (model.started) return "Placement in progress";
  if (!grid.pitch) return "Waiting for terrain";
  if (model.count < 0) return "Waiting for explosive count";
  if (!model.count) return "No explosives left";
  return "";
}

function currencyPrices(config: Config, book: Book): Prices {
  const prices = { ...book.currency };
  const hasMarket = Object.keys(prices).length > 0;
  for (const [name, value] of Object.entries(config.prices)) {
    const k = key(name);
    if (!hasMarket || k in prices) prices[k] = value;
  }
  return prices;
}

function encounter(
  frame: Frame,
  config: Config,
  book: Book,
  rareChest: RareChestStats,
) {
  const prices = { ...book.prices };
  for (const [name, value] of Object.entries(config.prices))
    prices[key(name)] = value;
  return prepare(frame, config, prices, rareChest);
}

const emptyGrid = (): Grid => ({ pitch: 0, cells: new Uint8Array() });

type Encounter = {
  model: Model;
  unit: number;
  placed: Frame["placed"];
  progress?: Route;
};

// Only the frame loop mutates encounter state. The market and worker publish snapshots.
export const makeSession = (demo: boolean, solve?: Solver) =>
  Effect.gen(function* () {
    const market = yield* makeMarket;
    const chests = yield* makeChestTracker(demo);
    const search = yield* makeSearch(solve);
    let config = demo ? defaultConfig : yield* loadConfig;
    let area = "";
    let grid = emptyGrid();
    let active: Encounter | undefined;
    let book = demoBook;
    let autoPlan = demo;

    const reload = Effect.gen(function* () {
      const next = yield* loadConfig;
      yield* search.clear;
      yield* market.reset;
      config = next;
      active = undefined;
      return true;
    }).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* Effect.logWarning("Invalid settings", error);
          yield* search.note("Invalid settings");
          return false;
        }),
      ),
    );

    const plan = Effect.gen(function* () {
      const model = active?.model;
      if (model && !blockedReason(model, grid))
        yield* search.start({ model, grid, config });
    });

    const reconcile = Effect.fnUntraced(function* (
      previous: Model,
      next: Model,
      placed: Frame["placed"],
      replacedGrid: boolean,
    ) {
      const { phase, route } = yield* search.read;
      if (phase === "Idle") return;
      if (!replacedGrid && !invalidatesRoute(previous, next)) {
        if (!next.started) return;
        if (phase === "Solved") {
          const progress = followRoute(next, grid, route, placed);
          if (progress.path.length) return progress;
        }
      }
      yield* search.clear;
      if (!next.started) yield* search.note("Encounter changed - press F5");
    });

    const update = Effect.fnUntraced(function* (frame: Frame) {
      const id = frame.pid + ":" + frame.area;
      if (area !== id) {
        area = id;
        grid = emptyGrid();
        active = undefined;
        yield* search.clear;
      }
      if (!frame.updated) return;
      if (frame.terrain.length)
        grid = { pitch: frame.pitch, cells: frame.terrain };
      if (!demo) {
        yield* market.select(
          frame.pid ? config.league || frame.league : "",
          config.online,
        );
        book = yield* market.read;
      }
      const currency = currencyPrices(config, book);
      yield* chests.observe(frame, currency);
      if (!frame.active) {
        if (active) yield* search.clear;
        active = undefined;
        return;
      }
      const rareChest = chests.stats(currency, minChestSamples(config));
      const model = encounter(frame, config, book, rareChest);
      const progress = active
        ? yield* reconcile(
            active.model,
            model,
            frame.placed,
            frame.terrain.length > 0,
          )
        : undefined;
      active = {
        model,
        unit: frame.world_scale,
        placed: frame.placed,
        progress,
      };
      if (autoPlan) {
        autoPlan = false;
        yield* plan;
      }
    });

    const display = Effect.fnUntraced(function* (
      frame: Frame,
      rect: Display["bounds"] | null,
    ) {
      if (!active || !visible(frame, rect)) return null;
      const { model, unit, placed, progress } = active;
      const { route, phase, note } = yield* search.read;
      return {
        bounds: rect,
        view: frame.view,
        unit,
        remaining: model.count,
        radius: model.radius,
        range: model.range,
        start: model.start,
        route: phase === "Solved" && progress ? progress : route,
        placed,
        rewards: model.rewards,
        hazards: model.hazards,
        rareChest: chests.stats(
          currencyPrices(config, book),
          minChestSamples(config),
        ),
        demo,
        status:
          phase === "Running"
            ? "Calculating"
            : blockedReason(model, grid) || note || "Ready",
        market: [book.league, book.status].join(" / "),
      } satisfies Display;
    });
    return { update, display, plan, clear: search.clear, reload };
  });
