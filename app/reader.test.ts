import { test, expect } from "bun:test";
import { Effect } from "effect";
import { openReader } from "./reader";
test("reflect-cpp Effect RPC sends the area grid once and view data independently", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const api = yield* openReader(true);
        const first = yield* api.ReadFrame({ refresh: true });
        expect(first.terrain.length).toBe(64000);
        expect(first.targets[0].marker).toBe("EliteMarker");
        expect(first.stations[0].holes).toBe(10);
        const view = yield* api.ReadFrame({ refresh: false });
        expect(view.area).toBe(first.area);
        expect(view.updated).toBe(false);
        expect(view.terrain.length).toBe(0);
        const next = yield* api.ReadFrame({ refresh: true });
        expect(next.terrain.length).toBe(0);
        expect(next.relics).toEqual(first.relics);
      }),
    ),
  );
});
