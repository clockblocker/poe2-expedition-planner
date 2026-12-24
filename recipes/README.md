# Expedition recipe catalog

The planner ships a [snapshot](../data/expedition2_recipes.json) and [generated TypeScript](generated.ts). Playing, building and testing require neither a game installation nor a download of game data.

```ts
import { Schema } from "effect";
import { RecipeIds, RuneName, Runes } from "./recipes/generated";
import { recipeById } from "./recipes/catalog";

const recipe = recipeById(RecipeIds.Slot5PerfectJewellersOrb1);
const isRune = Schema.is(RuneName);
const startsWithPrismatic = recipe?.runes[0] === Runes.Prismatic;
```

Hover a recipe ID for its outcome, count, ordered rune sequence, level range and build-specific row. Hover a rune for its row and recipe count. The [schema definitions](schema.ts) document individual fields. Use IDs for lookup across updates because row numbers change. The planner still uses the minimum area level for partial matches. The snapshot also records the game's maximum level for inspection.

## Updating after a patch

Use the Steam folder containing `Bundles2`. Set `POE2_DIR` or pass the directory after the command for a non-default installation.

```powershell
bun run recipes:verify
bun run recipes:update "D:\SteamLibrary\steamapps\common\Path of Exile 2"
bun run recipes:check
bun test recipes
```

- `recipes:verify` reads the four local game tables and compares both outputs without writing.
- `recipes:update` validates the extracted rows and regenerates both files. Review the diff before committing them together. The snapshot records the Steam build ID when available and SHA-256 digests of the decompressed tables.
- `recipes:generate` rebuilds TypeScript offline from the snapshot. Use it after changing the generator or hover text.
- `recipes:check` validates the snapshot and compares generated output offline. CI runs this check and the recipe tests. Only `recipes:verify` detects changes to installed game data.
- `recipes:hover` uses TypeProbe 5 on PATH to audit signatures and check completions. Set `TYPEPROBE_TS_EXE` to override the bundled TypeScript compiler.

## Comparing reflect-cpp

After `bun run native`, run `bun run recipes:reflect` to build the optional [C++ catalog generator](../contract/catalog.cpp). It reads the same snapshot with reflect-cpp and writes a standalone Effect module to `build/recipes.ts`. The [comparison](../contract/compare.ts) type-checks the generated module, round-trips the snapshot, compares both sets of completion keys and checks field documentation and invalid inputs.

Run `bun run recipes:hover --reflect` with TypeProbe 5 to check generated member hovers and completions. It reports the standalone module's inferred type sizes. The normal `recipes:hover` command enforces the strict size check on the app module.

The app keeps its named codecs and cross-field validation. At reflect-cpp revision `d2c20502`, the inline recipe enum expands into the inferred recipe and catalog types. The standalone codec checks the shape of the data but allows inconsistent rune counts, invalid rune references and inverted level ranges.

## Source and layout

The original planner inherited its catalog from [POE2Radar](https://github.com/Sikaka/POE2Radar/blob/a84a8b68f16eee91558729e731a3cc13c564346f/src/POE2Radar.Core/Game/RuneMonolithCatalog.cs). The [extractor](codegen/extract.ts) now uses [pathofexile-dat](https://github.com/SnosMe/poe-dat-viewer) to read the English `Data/Balance/*.datc64` files directly from Steam bundles.

| Table | Use |
| --- | --- |
| Expedition2Recipes | Ordered rune references, outcome, count and area level limits |
| Expedition2Runes | Row to rune name |
| Expedition2RunesWeights | Highlighted rune, one-based slot, size and area level range |
| BaseItemTypes | Item metadata path and English price lookup name |

The extractor pins selected column positions from [poe-tool-dev/dat-schema](https://github.com/poe-tool-dev/dat-schema) format 7, revision timestamp 1798027214. A changed row width stops extraction before output is written. A same-width layout change can still require review. Check the named columns against the updated schema before changing offsets. If the rune count changes, also review the native reader's fallback index calculation in [reader.cpp](../engine/reader.cpp).
