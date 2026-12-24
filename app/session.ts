import { Effect } from "effect";
import type { Frame } from "./contract";
import { defaultConfig, loadConfig, type Config } from "./config";
import { demoBook, makeMarket, type Book } from "./market";
import {
  followRoute,
  invalidatesRoute,
  prepare,
  type Grid,
  type Model,
  type Route,
} from "./planner";
import { key } from "./prices";
import { makeSearch, type Solver } from "./search";
import { visible, type Display } from "./screen";

function blockedReason(model: Model, grid: Grid) {
  if (model.started) return "Placement in progress";
  if (!grid.pitch) return "Waiting for terrain";
  if (model.count < 0) return "Waiting for explosive count";
  if (!model.count) return "No explosives left";
  return "";
}

function encounter(frame: Frame, config: Config, book: Book) {
  const prices = { ...book.prices };
  for (const [name, value] of Object.entries(config.prices))
    prices[key(name)] = value;
  return prepare(frame, config, prices);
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
      if (!frame.active) {
        if (active) yield* search.clear;
        active = undefined;
        return;
      }
      const model = encounter(frame, config, book);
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
