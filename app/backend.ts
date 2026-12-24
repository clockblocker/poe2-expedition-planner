import { Effect } from "effect";
import { openReader } from "./reader";
import { defaultConfig, loadConfig } from "./config";
import { cached, refresh, key, type Book } from "./prices";
import {
  invalidatesRoute,
  empty,
  prepare,
  type Grid,
  type Model,
  type Route,
} from "./planner";
import { visible, type Display } from "./screen";
import { bounds, pressed } from "./windows";
import { createInterface } from "node:readline";

const demo = process.argv.includes("--demo");
const smoke = process.argv.includes("--smoke");
const input = createInterface({ input: process.stdin });
const commands = new Set<string>();
input.on("line", (s) => commands.add(s));
if (!smoke) input.on("close", () => process.exit(0));
const run = Effect.gen(function* () {
  const api = yield* openReader(demo);
  let config = demo ? defaultConfig : yield* Effect.promise(loadConfig);
  let area = "",
    grid: Grid = { pitch: 0, cells: new Uint8Array() },
    route = empty(),
    model: Model | undefined;
  let worker: Worker | undefined,
    blocked = "",
    note = "",
    next = 0,
    lastSent = false;
  let book: Book = {
    league: "",
    status: "Waiting for league",
    prices: {},
    fetched: 0,
  };
  let nextPrice = 0,
    pricing = false,
    autoDemo = demo;
  function cancel() {
    worker?.terminate();
    worker = undefined;
    route = empty();
    note = "";
  }
  function start() {
    if (!model || blocked) return;
    cancel();
    const job = (worker = new Worker(
      new URL("./worker.ts", import.meta.url).href,
    ));
    job.onmessage = ({ data }: { data: Route }) => {
      if (worker !== job) return;
      route = data;
      note = route.path.length ? "Route ready" : "No valid targets";
      worker = undefined;
      job.terminate();
    };
    job.onerror = (e) => {
      if (worker === job) {
        note = "Search failed";
        worker = undefined;
        console.error(e.message);
      }
      job.terminate();
    };
    job.postMessage({ model, grid, config });
  }
  yield* Effect.addFinalizer(() => Effect.sync(cancel));
  function updatePrices(league: string) {
    if (demo) {
      book = {
        league: "Demo",
        status: "Sample prices",
        prices: { "perfect jeweller's orb": 222, "divine orb": 15 },
        fetched: 0,
      };
      return;
    }
    if (!config.online) {
      book = { league, status: "Manual", prices: {}, fetched: 0 };
      return;
    }
    if (!league) {
      book = {
        league: "",
        status: "Waiting for league",
        prices: {},
        fetched: 0,
      };
      return;
    }
    if (league !== book.league) {
      book = { league, prices: {}, status: "Loading", fetched: 0 };
      nextPrice = 0;
    }
    if (pricing || Date.now() < nextPrice) return;
    pricing = true;
    void (async () => {
      const old = await cached(league);
      if (config.online && book.league === league) book = old;
      const updated =
        old.fetched > Date.now() - 900000
          ? old
          : await Effect.runPromise(refresh(league));
      if (config.online && book.league === league) {
        book = updated;
        nextPrice =
          Date.now() + (updated.status.includes("Offline") ? 60000 : 900000);
      }
    })()
      .catch(console.error)
      .finally(() => {
        pricing = false;
      });
  }
  let state;
  for (;;) {
    if (commands.delete("quit")) break;
    if (commands.delete("reload") && !demo) {
      const loaded = yield* Effect.promise(() =>
        loadConfig().catch((e) => {
          console.error("Invalid settings", e);
          return null;
        }),
      );
      if (loaded) {
        config = loaded;
        cancel();
        next = 0;
        nextPrice = 0;
        book = { ...book, league: "", prices: {} };
      } else note = "Invalid settings";
    }
    const refreshNow = Date.now() >= next;
    const frame = yield* api.ReadFrame({ refresh: refreshNow });
    if (frame.version !== 1) throw Error("Incompatible reader");
    if (frame.updated) next = Date.now() + (frame.pid || demo ? 250 : 2000);
    const id = frame.pid + ":" + frame.area;
    if (area !== id) {
      area = id;
      grid = { pitch: 0, cells: new Uint8Array() };
      model = undefined;
      cancel();
    }
    if (frame.updated) {
      state = frame;
      if (frame.terrain.length)
        grid = { pitch: frame.pitch, cells: frame.terrain };
      if (frame.pid || demo) updatePrices(config.league || frame.league);
      if (!frame.active) {
        cancel();
        model = undefined;
      } else {
        const prices = { ...book.prices };
        for (const [name, value] of Object.entries(config.prices))
          prices[key(name)] = value;
        const m = prepare(frame, config, prices);
        if (model && invalidatesRoute(model, m)) cancel();
        if (m.started && worker) cancel();
        if (
          model &&
          !m.started &&
          (route.path.length || worker) &&
          JSON.stringify(m.rewards) !== JSON.stringify(model.rewards)
        ) {
          cancel();
          note = "Rewards changed - press F5";
        }
        model = m;
        blocked = m.started
          ? "Placement in progress"
          : !grid.pitch
            ? "Waiting for terrain"
            : m.count < 0
              ? "Waiting for explosive count"
              : !m.count
                ? "No explosives left"
                : "";
        if (autoDemo) {
          autoDemo = false;
          start();
        }
      }
    }
    const rect = demo
      ? { x: 0, y: 0, width: 1280, height: 800 }
      : bounds(frame.pid);
    const go = rect && pressed(0x74),
      clear = rect && pressed(0x75),
      quit = rect && pressed(0x78);
    if (quit) break;
    if (clear || commands.delete("clear")) cancel();
    if (go || commands.delete("plan")) start();
    if (model && state && visible(frame, rect)) {
      const payload: Display = {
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
        status: worker ? "Calculating" : blocked || note || "Ready",
        market: [book.league, book.status].join(" / "),
      };
      if (!smoke || route.path.length) console.log(JSON.stringify(payload));
      lastSent = true;
      if (smoke && route.path.length) break;
    } else if (lastSent) {
      console.log("null");
      lastSent = false;
    }
    yield* Effect.sleep(frame.active ? 15 : 150);
  }
});
Effect.runPromise(Effect.scoped(run)).then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
