import { expect, test } from "bun:test";
import { Effect, Ref } from "effect";
import { defaultConfig } from "../../contracts/config";
import { frame } from "../../testing/fixture";
import { prepare } from "../model";
import { makeSearch } from "./search";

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
