import { expect, test } from "bun:test";
import { Effect } from "effect";
import { frame } from "../testing/fixture";
import { offers } from "./prices";
import { parsePrices } from "./quotes";

test("poe.ninja rates, reward stack counts, rune positions and unpriced rewards", async () => {
  const prices = await Effect.runPromise(
    parsePrices({
      core: { primary: "divine", rates: { exalted: 200 } },
      items: [{ id: "divine", name: "Divine Orb" }],
      lines: [{ id: "divine", primaryValue: 1 }],
    }),
  );
  const best = offers(frame.stations[0], 82, prices)[0];
  expect(best.count).toBe(10);
  expect(best.ex).toBe(2000);
  expect(
    offers(
      {
        ...frame.stations[0],
        unique: false,
        slot: 0,
        rune: "Prismatic",
        holes: 5,
      },
      82,
      { "perfect jeweller's orb": 222 },
    )[0].ex,
  ).toBe(222);
  expect(
    offers(
      {
        ...frame.stations[0],
        unique: false,
        slot: 5,
        rune: "Prismatic",
        holes: 5,
      },
      82,
      prices,
    ),
  ).toHaveLength(0);
  expect(offers(frame.stations[0], 82, {})[0].ex).toBe(0);
  const missing = await Effect.runPromise(
    Effect.flip(parsePrices({ core: { primary: "chaos" }, lines: [] })),
  );
  expect(missing._tag).toBe("MissingExchangeRate");
});
