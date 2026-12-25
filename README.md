# Expedition Planner

A Windows x64 planner for Path of Exile 2 Expedition encounters and Logbooks. Press **F5** before placing explosives. Follow the numbered circles manually. Red crosses mark remnants the planner avoids, including ones whose modifiers it cannot read.

## Build and run

Install Bun, CMake 3.25 or newer, Ninja, and LLVM-MinGW with C++23 support. Put `bun`, `cmake`, `ninja`, `clang` and `clang++` on PATH. The first build downloads a pinned reflect-cpp archive. Electron downloads its runtime on first use.

```powershell
bun install --frozen-lockfile
bun run build
bun run demo
```

The demo uses a synthetic encounter and sample prices. It runs without a game client or market connection. Close the demo before starting the live overlay.

```powershell
bun run start
```

The live app starts in the Windows tray. The transparent, click-through window appears when PoE2 has focus and an active encounter is readable. Use windowed or borderless mode. The reader needs permission to read the game process. Memory layouts change with game patches, and using a third-party reader carries account risk. The app reads game data and listens for controls. It sends no game input.

| Key | Action |
| --- | --- |
| F5 | Calculate or recalculate before placing explosives |
| F6 | Cancel the worker and clear the route |
| F9 | Exit |

## Settings and prices

The first live launch copies the defaults in `data/settings.json` into `settings.json` at the project root. Use **Open settings** in the tray menu, save your changes, then select **Reload settings**.

- Set `avoid` for dangerous remnant modifiers. By default the planner avoids no leech, culling strike and unreadable remnants. Review immunities for your build.
- Set `explosives`, `radius`, or `range` to override automatic readings. Zero enables detection. Distances are in grid cells. A verified lower count takes priority. The HUD detector looks for the English placement prompt.
- Tune target weights and remnant bonuses in `weights` and `rules`. The search keeps up to `beam` alternatives per step and runs for up to `seconds`. It can return fewer placements when extra blasts add no score.
- With `online` enabled, Bun requests league prices from poe.ninja and caches them in `prices-cache.json`. Set `league` to override the detected league. The only query parameters are the league and market category. Use `online: false` for manual pricing only.
- Each monolith uses the highest priced eligible recipe, including stack size, in Exalted Orbs. The total is potential reward value. It assumes the required runes are available and excludes their cost. Missing quotes contribute zero to the score. Override individual unit prices in `prices`, for example `{"Perfect Jeweller's Orb": 222}`.
- Rare Expedition currency chests (`RewardChestCurrencyRare` markers / rare currency chests) are tracked in the background after detonation. Newly dropped currency items are attributed to each opened rare currency chest and stored as raw item counts in `chest-samples.json`, then re-priced live using current `Currency` quotes. Once `rareCurrencyMinSamples` (default `30`) is reached, the empirical Exalted Orb EV is included in route scoring and the displayed route total.
- A changed target, remnant, reward, terrain grid or area clears the route. Press **F5** to recalculate before placing explosives. Once placement begins, each explosive must match a different step in the route prefix within five grid cells. The overlay checks the remaining range, terrain and count from the actual placements and clears the route if it no longer fits.
- Each market category refreshes every 15 minutes. A failed category retries every minute and can use its last quotes for up to an hour. A successful response replaces that category, including when it is empty. The first successful refresh replaces older flat caches because their quotes have no category timestamps.

## Architecture

The [application guide](app/README.md) maps the TypeScript modules and traces a route from the native reader to the overlay.

The [poe.ninja client](ninja/README.md) is generated from a checked-in snapshot of the public PoE2 economy reference. Run `bun run ninja:update` to refresh it or `bun run ninja:hover` to inspect types and category completions with TypeProbe.

- C++ reads game state, camera, map, terrain, and raw encounter data. The types and `ReaderApi` procedure group in `contract/` define the wire contract.
- The generators and native MessagePack router share [reflect-cpp PR 375](https://github.com/clockblocker/reflect-cpp/pull/375) at `3568994814b66269712aa981c500047dc72b8865`. With `.msgpack = true`, `generate_typescript` writes Effect schemas, the RPC group and a complete MessagePack serializer to `build/wire.ts`. The app derives its nested types from the generated success schema and sets a 72 MiB buffer limit for terrain and encounter data. Run `bun run native` after editing the C++ contract.
- Bun connects Effect's RPC client to the reader through private child-process pipes. A full read refreshes the encounter and sends terrain once per area. Lightweight reads update the view between refreshes.
- The Bun backend runs one scoped Effect program. The session tracks encounter state. The market service tracks each category separately. Switching leagues interrupts the old refresh. The search service runs the synchronous planner in a worker and terminates it when the search is cancelled or the session closes.
- Electron hosts the local React SVG overlay with node integration disabled. The backend reserves stdout for JSON frames and sends diagnostics to stderr. Electron validates the display schema and keeps only the latest pending frame until React finishes rendering. Run `bun run desktop` after editing the main or preload scripts and `bun run ui` after changing the renderer. The full build does both.
- The original POE2Radar layout and Expedition rules are retained under the repository's MIT license. The search implementation is new and may select different routes. The [recipe generator](recipes/README.md) rebuilds the English catalog and typed Effect schemas from a local PoE2 Steam installation. Run `bun run recipes:verify` to check a game update without writing files.

## Checks

```powershell
bun run e2e
```

This builds the native reader and bindings, type-checks and lints the app, runs the tests and starts an offscreen React replay. Tests cover RPC framing, pricing and cache expiry, settings reloads, search cancellation, scoring, hazards, visibility and projection. Native tests cover encounter snapshots, terrain sizes and camera normalization. The replay requires a clean backend exit and verifies the route and priced reward in the rendered overlay. These checks do not verify live game offsets or alignment.

Run `bun run lint` after generating the bindings for a faster check. CI runs type-aware Oxlint with the strict Effect preset and additional rules for side effects inside Effect programs. The platform adapters and their integration tests use Effect's unstable RPC, HTTP, filesystem and runtime APIs, so only those files opt out of the unstable API warning. Generated bindings are type-checked and excluded from lint.
