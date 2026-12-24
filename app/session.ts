import { Effect, Equal } from "effect";
import type { Frame } from "./contract";
import { defaultConfig, loadConfig, type Config } from "./config";
import { demoBook, makeMarket, type Book } from "./market";
import { invalidatesRoute, prepare, type Grid, type Model } from "./planner";
import { key } from "./prices";
import { makeSearch } from "./search";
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

// Only the frame loop mutates encounter state. The market and worker publish snapshots.
export const makeSession = (demo: boolean) =>
  Effect.gen(function* () {
    const market = yield* makeMarket;
    const search = yield* makeSearch();
    let config = demo ? defaultConfig : yield* loadConfig;
    let area = "";
    let grid = emptyGrid();
    let model: Model | undefined;
    let state: Frame | undefined;
    let book = demoBook;
    let autoPlan = demo;

    const reload = Effect.gen(function* () {
      const next = yield* loadConfig;
      yield* search.clear;
      yield* market.reset;
      config = next;
      model = undefined;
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
      if (model && !blockedReason(model, grid))
        yield* search.start({ model, grid, config });
    });

    const reconcile = Effect.fnUntraced(function* (
      previous: Model,
      next: Model,
    ) {
      const { running, route } = yield* search.read;
      if (invalidatesRoute(previous, next) || (next.started && running)) {
        yield* search.clear;
      } else if (
        !next.started &&
        (running || route.path.length) &&
        !Equal.equals(previous.rewards, next.rewards)
      ) {
        yield* search.clear;
        yield* search.note("Rewards changed - press F5");
      }
    });

    const update = Effect.fnUntraced(function* (frame: Frame) {
      const id = frame.pid + ":" + frame.area;
      if (area !== id) {
        area = id;
        grid = emptyGrid();
        model = undefined;
        yield* search.clear;
      }
      if (!frame.updated) return;
      state = frame;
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
        if (model) yield* search.clear;
        model = undefined;
        return;
      }
      const next = encounter(frame, config, book);
      if (model) yield* reconcile(model, next);
      model = next;
      if (autoPlan) {
        autoPlan = false;
        yield* plan;
      }
    });

    const display = Effect.fnUntraced(function* (
      frame: Frame,
      rect: Display["bounds"],
    ) {
      if (!model || !state || !visible(frame, rect)) return null;
      const { route, running, note } = yield* search.read;
      return {
        bounds: rect,
        view: frame.view,
        unit: state.world_scale,
        remaining: model.count,
        radius: model.radius,
        range: model.range,
        start: model.start,
        route,
        placed: state.placed,
        rewards: model.rewards,
        hazards: model.hazards,
        demo,
        status: running
          ? "Calculating"
          : blockedReason(model, grid) || note || "Ready",
        market: [book.league, book.status].join(" / "),
      } satisfies Display;
    });
    return { update, display, plan, clear: search.clear, reload };
  });
