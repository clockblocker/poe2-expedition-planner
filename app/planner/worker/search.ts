import { Data, Effect, FiberHandle, Ref } from "effect";
import type { Config } from "../../contracts/config";
import type { Model } from "../model";
import { empty, type Grid, type Route } from "../solver";

export type SearchInput = { model: Model; grid: Grid; config: Config };
export class SearchError extends Data.TaggedError("SearchError")<{
  readonly cause: unknown;
}> {}

const runWorker = (input: SearchInput) =>
  Effect.acquireUseRelease(
    Effect.try({
      try: () => new Worker(new URL("./main.ts", import.meta.url).href),
      catch: (cause) => new SearchError({ cause }),
    }),
    (worker) =>
      Effect.callback<Route, SearchError>((resume) => {
        worker.onmessage = ({ data }: MessageEvent<Route>) =>
          resume(Effect.succeed(data));
        worker.onerror = (event) =>
          resume(Effect.fail(new SearchError({ cause: event.message })));
        try {
          worker.postMessage(input);
        } catch (cause) {
          resume(Effect.fail(new SearchError({ cause })));
        }
      }),
    (worker) => Effect.sync(() => worker.terminate()),
  );

type SearchState = {
  phase: "Idle" | "Running" | "Solved";
  route: Route;
  note: string;
};
const idle = (): SearchState => ({ route: empty(), note: "", phase: "Idle" });
export type Solver = typeof runWorker;
export const makeSearch = (solve = runWorker) =>
  Effect.gen(function* () {
    const job = yield* FiberHandle.make();
    const result = yield* Ref.make(idle());
    const clear = FiberHandle.clear(job).pipe(
      Effect.andThen(Ref.set(result, idle())),
    );
    const start = Effect.fn("startSearch")(function* (input: SearchInput) {
      yield* FiberHandle.clear(job);
      yield* Ref.set(result, {
        ...idle(),
        phase: "Running",
      } satisfies SearchState);
      yield* FiberHandle.run(
        job,
        solve(input).pipe(
          Effect.tapError((error) => Effect.logError("Search failed", error)),
          Effect.match({
            onFailure: () => ({ ...idle(), note: "Search failed" }),
            onSuccess: (route): SearchState => ({
              route,
              phase: "Solved",
              note: route.path.length ? "Route ready" : "No valid targets",
            }),
          }),
          Effect.flatMap((value) => Ref.set(result, value)),
        ),
      );
    });
    const note = (message: string) =>
      Ref.update(result, (value) => ({ ...value, note: message }));
    return { read: Ref.get(result), start, clear, note };
  });
