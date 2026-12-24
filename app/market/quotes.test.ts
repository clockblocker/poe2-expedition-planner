import { expect, test } from "bun:test";
import { Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { StashOverview } from "../../ninja/generated";
import { memoryFiles } from "../testing/files";
import { makeMarket } from "./quotes";

const json = Schema.fromJsonString(Schema.Unknown);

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
