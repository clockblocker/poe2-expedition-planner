# Expedition recipe catalog

The planner ships a [snapshot](../data/expedition2_recipes.json) and [reflect-cpp bindings](generated.ts). Import the [validated schemas](schema.ts) to get both field checks and catalog rules. Playing, building and testing require neither a game installation nor a download of game data.

```ts
import { Schema } from "effect";
import { RecipeIds, RuneName, Runes } from "./recipes/schema";
import { recipeById } from "./recipes/catalog";

const recipe = recipeById(RecipeIds.Slot5PerfectJewellersOrb1);
const isRune = Schema.is(RuneName);
const startsWithPrismatic = recipe?.runes[0] === Runes.Prismatic;
```

Hover a recipe ID for its outcome, count, ordered rune sequence, level range and build-specific row. Hover a rune for its row and recipe count. The [C++ contract](../contract/catalog.cpp) supplies the field documentation. Use IDs for lookup across updates because row numbers change. The planner still uses the minimum area level for partial matches. The snapshot also records the game's maximum level for inspection.

## Updating after a patch

Install the [native build tools](../README.md#build-and-run) first. The catalog commands and generator tests build `cataloggen` automatically. The first build downloads the pinned reflect-cpp archive. Use the Steam folder containing `Bundles2`. Set `POE2_DIR` or pass the directory after the command for a non-default installation.

```powershell
bun run recipes:verify
bun run recipes:update "D:\SteamLibrary\steamapps\common\Path of Exile 2"
bun run recipes:check
bun test recipes
```

- `recipes:verify` reads the four local game tables and compares both outputs without changing the checked-in files.
- `recipes:update` validates the extracted rows and regenerates both files. Review the diff before committing them together. The snapshot records the Steam build ID when available and SHA-256 digests of the decompressed tables.
- `recipes:generate` rebuilds TypeScript offline from the snapshot. Use it after changing the generator or hover text.
- `recipes:check` validates the snapshot and compares generated output offline. CI runs this check and the recipe tests. Only `recipes:verify` detects changes to installed game data.
- `recipes:hover` uses TypeProbe 5 on PATH to audit signatures and check completions. Set `TYPEPROBE_TS_EXE` to override the bundled TypeScript compiler.

## Generation and validation

The [Bun CLI](codegen/generate.ts) stages a candidate snapshot in a temporary build directory. The [C++ generator](../contract/catalog.cpp) reads the candidate, builds the documented recipe and rune enums, and calls reflect-cpp to emit all Effect schemas. Bun loads that fresh module so an update can introduce new IDs. It validates the candidate before writing either checked-in file. A SHA-256 comment ties the bindings to the entire snapshot, including values that do not appear in hover text.

The native reader and generated Effect schemas enforce the field validators declared in C++. These include levels from 1 through 100, positive counts and slot positions, nonempty collections and reward strings, the catalog version, the optional Steam build ID and table digest formats.

The CLI and planner apply the same [Effect checks](rules.ts) for relationships between fields and rows. They verify recipe sizes, level ordering, slot positions, rewards, row order, unique names and IDs, and rune references. An error at `["recipes"][12]["runeIdx"][1]` identifies the second rune of recipe row 12.

## Source and layout

The original planner inherited its catalog from [POE2Radar](https://github.com/Sikaka/POE2Radar/blob/a84a8b68f16eee91558729e731a3cc13c564346f/src/POE2Radar.Core/Game/RuneMonolithCatalog.cs). The [extractor](codegen/extract.ts) now uses [pathofexile-dat](https://github.com/SnosMe/poe-dat-viewer) to read the English `Data/Balance/*.datc64` files directly from Steam bundles.

| Table | Use |
| --- | --- |
| Expedition2Recipes | Ordered rune references, outcome, count and area level limits |
| Expedition2Runes | Row to rune name |
| Expedition2RunesWeights | Highlighted rune, one-based slot, size and area level range |
| BaseItemTypes | Item metadata path and English price lookup name |

The extractor pins selected column positions from [poe-tool-dev/dat-schema](https://github.com/poe-tool-dev/dat-schema) format 7, revision timestamp 1798027214. A changed row width stops extraction before output is written. A same-width layout change can still require review. Check the named columns against the updated schema before changing offsets. If the rune count changes, also review the native reader's fallback index calculation in [reader.cpp](../engine/reader.cpp).
