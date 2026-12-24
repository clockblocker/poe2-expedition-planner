# poe.ninja for Path of Exile 2

Import from [generated.ts](generated.ts). The planner uses the same client in [quotes.ts](../app/market/quotes.ts).

```ts
import { Effect } from "effect";
import { BunHttpClient } from "@effect/platform-bun";
import { Exchange, Stash, makeClient } from "./generated";

const prices = Effect.gen(function* () {
  const client = yield* makeClient();
  const leagues = yield* client.leagues();
  if (!leagues.length) return;
  const league = leagues[0].id;
  const currency = yield* client.exchange({ league, type: Exchange.Currency });
  const jewels = yield* client.stash({ league, type: Stash.UniqueJewels });
  return { currency, jewels };
}).pipe(Effect.provide(BunHttpClient.layer));
```

`NinjaApi` is the Effect HttpApi contract. The client exposes decoded responses and fails with `NinjaError` on HTTP or schema errors. Each DTO name doubles as a runtime codec and a TypeScript type inferred from the same schema. The generated interfaces keep hovers short and field documentation available. String literal completion works directly inside each query's `type` field.

Exchange prices join `lines` to `items` by string ID. Stash lines carry their own names and numeric IDs. Prices use each response's `core.primary`. The client accepts an optional proxy origin, for example `makeClient("https://proxy.example")`. See the [provider's usage guidelines](https://poe.ninja/docs/api) for caching, identification and deployment.

## Regeneration

Run these commands from the repository root with Bun.

| Command | Behavior |
| --- | --- |
| `bun run ninja:generate` | Rebuild the module offline from [reference.json](reference.json) and [fields.ts](codegen/fields.ts). |
| `bun run ninja:check` | Compare the generated module with a fresh offline build without writing files. |
| `bun run ninja:upstream` | Check the published reference for changes without writing files. |
| `bun run ninja:update` | Read the published reference and rewrite the snapshot and client. Review both diffs. |
| `bun test ninja` | Test the generated client against local HTTP fixtures. |
| `bun run ninja:hover` | Audit exports, inspect editor hovers and verify category completions. Requires TypeProbe 5 on PATH. The script uses TypeScript 7.0.2 bundled with the pinned Effect tooling unless `TYPEPROBE_TS_EXE` is set. |

The [official HTML reference](https://poe.ninja/docs/api) supplies routes, accepted category names and documented response fields. It omits wire types, optionality and some nested structures. [fields.ts](codegen/fields.ts) supplies those details and original hover text. When the published field list changes, the generator stops before writing until the field definitions are reviewed. If the documentation layout changes, check [reference.ts](codegen/reference.ts).

The planner selects a subset of the generated categories to limit requests. Adding a category upstream does not automatically add a network call. CI checks the snapshot and tests offline on pull requests, then checks the published reference on pushes to main.
