import { expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import {
  Exchange,
  ExchangeQuery,
  makeClient,
  type NinjaClient,
  Stash,
  StashQuery,
} from "./generated";
import reference from "./reference.json";

const league = "Test & Trade";
const core = { primary: "divine", rates: { exalted: 200 } };
const fixtures = new Map<string, unknown>([
  [reference.leagues.path, [{ id: league, name: league }]],
  [
    reference.exchange.path,
    {
      core,
      items: [{ id: "orb", name: "Orb" }],
      lines: [{ id: "orb", primaryValue: 2 }],
    },
  ],
  [
    reference.stash.path,
    {
      core,
      lines: [{ id: 77, name: "Flask", primaryValue: 5, listingCount: 4 }],
    },
  ],
]);

test("the three generated operations encode queries and decode endpoint-specific payloads", async () => {
  const calls: URL[] = [];
  const http = HttpClient.make((request, url) => {
    calls.push(url);
    expect(request.method).toBe("GET");
    expect(request.headers["user-agent"]).toContain(
      "clockblocker/poe2-expedition-planner",
    );
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        Response.json(fixtures.get(url.pathname)),
      ),
    );
  });
  await Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* makeClient("https://proxy.example");
      const leagues = yield* client.leagues();
      const id = leagues[0].id;
      const exchange = yield* client.exchange({
        league: id,
        type: Exchange.Currency,
      });
      const stash = yield* client.stash({
        league: id,
        type: Stash.UniqueFlasks,
      });
      expect(exchange.lines[0].id).toBe(exchange.items[0].id);
      expect(stash.lines[0].primaryValue).toBe(5);
      expect(stash.lines[0].listingCount).toBe(4);
    }).pipe(Effect.provideService(HttpClient.HttpClient, http)),
  );
  expect(calls.map((url) => url.pathname)).toEqual([...fixtures.keys()]);
  expect(calls.every((url) => url.origin === "https://proxy.example")).toBe(
    true,
  );
  expect(calls[0].search).toBe("");
  expect(
    calls.slice(1).map((url) => Object.fromEntries(url.searchParams)),
  ).toEqual([
    { league, type: "Currency" },
    { league, type: "UniqueFlasks" },
  ]);
});

test("each category belongs to its documented endpoint", () => {
  const acceptsExchange = Schema.is(ExchangeQuery);
  const acceptsStash = Schema.is(StashQuery);
  for (const type of reference.exchange.categories)
    expect(acceptsExchange({ league, type })).toBe(true);
  for (const type of reference.stash.categories)
    expect(acceptsStash({ league, type })).toBe(true);
  expect(acceptsExchange({ league, type: Stash.PrecursorTablets })).toBe(false);
  expect(acceptsStash({ league, type: Exchange.Forgemarks })).toBe(false);
  expect(acceptsExchange({ league: "", type: Exchange.Currency })).toBe(false);
});

test("mismatched payloads fail in the typed error channel", async () => {
  const http = HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        Response.json(fixtures.get(reference.stash.path)),
      ),
    ),
  );
  const error = await Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* makeClient();
      return yield* Effect.flip(
        client.exchange({ league, type: Exchange.Currency }),
      );
    }).pipe(Effect.provideService(HttpClient.HttpClient, http)),
  );
  expect(error._tag).toBe("SchemaError");
});

// These compile-time checks fail if either query widens to a plain string.
export function checkQueries(client: NinjaClient) {
  return [
    // @ts-expect-error Stash-only categories cannot be exchanged.
    client.exchange({ league, type: Stash.UniqueWeapons }),
    // @ts-expect-error Exchange-only categories cannot be sent to the stash.
    client.stash({ league, type: Exchange.Currency }),
  ];
}
