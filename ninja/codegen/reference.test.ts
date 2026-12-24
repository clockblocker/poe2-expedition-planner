import { expect, test } from "bun:test";
import { extractReference } from "./reference";

const table = (name: string) =>
  `<table><tbody><tr><td><code>${name}</code></td><td>description</td></tr></tbody></table>`;
const route = (path: string) =>
  `<code><span>GET</span> /poe2/api/economy/${path}<span>?league={league}&amp;type={type}</span></code>`;
const page = `
<section>
  <code>GET /poe2/api/economy/leagues</code>
  <h3>Response <code>[]</code> EconomyLeagueDto</h3>${table("id")}
</section>
<section>
  ${route("exchange/current/overview")}
  <h4>PoE 1</h4>${table("Fragment")}
  <h4>PoE 2</h4>${table("Fragments")}
  <h3>Response lines[] CurrencyExchangeOverviewLineDto</h3>${table("id")}
  <h3>Response core CurrencyExchangeEconomyCoreDto</h3>${table("rates")}
</section>
<section>
  ${route("stash/current/item/overview")}
  <h4>PoE 1</h4>${table("UniqueWeapon")}
  <h4>PoE 2</h4>${table("UniqueWeapons")}
  <h3>Response PoE 1 lines[] ItemOverviewLineModel</h3>${table("chaosValue")}
  <h3>Response PoE 2 lines[] Poe2ItemOverviewLineDto</h3>${table("primaryValue")}
</section>`;

test("extracts only PoE2 routes and tables, even with nested markup", async () => {
  const ref = await extractReference(page);
  expect(ref.leagues.path).toBe("/poe2/api/economy/leagues");
  expect(ref.exchange.categories).toEqual(["Fragments"]);
  expect(ref.stash.categories).toEqual(["UniqueWeapons"]);
  expect(ref.stash.lines).toEqual(["primaryValue"]);
});

test("incomplete or ambiguous documentation cannot replace the snapshot", async () => {
  await expect(
    extractReference(page.replace("PoE 2", "Other")),
  ).rejects.toThrow("table");
  await expect(extractReference(page + page)).rejects.toThrow(
    "one PoE2 endpoint",
  );
  await expect(
    extractReference(page.replace("type={type}", "kind={type}")),
  ).rejects.toThrow("changed route");
});
