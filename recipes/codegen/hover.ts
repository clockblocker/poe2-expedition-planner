import { dirname, join } from "node:path";
import { RecipeIds, Runes } from "../schema";

const { platform, arch } = process;
const compiler =
  process.env.TYPEPROBE_TS_EXE ??
  join(
    dirname(
      Bun.resolveSync(
        `@effect/tsgo-${platform}-${arch}/package.json`,
        import.meta.dir,
      ),
    ),
    "artifacts",
    "typescript",
    "7.0.2",
    platform === "win32" ? "tsc.exe" : "tsc",
  );

function probe(...args: string[]) {
  const result = Bun.spawnSync(["typeprobe", ...args], {
    env: { ...process.env, TYPEPROBE_TS_EXE: compiler },
    stdout: "inherit",
    stderr: "inherit",
  });
  if (!result.success) process.exit(result.exitCode || 1);
}
const targets = [
  "recipes/schema.ts:RecipeIds",
  "recipes/catalog.ts:catalog",
  "recipes/catalog.ts:recipeById",
  "recipes/catalog.test.ts:jewel",
  "app/market/prices.ts:offers",
];
// Computed property names have documentation at their use sites.
const file = "recipes/catalog.test.ts";
const lines = (await Bun.file(file).text()).split("\n");
for (const name of ["Slot5PerfectJewellersOrb1", "Prismatic", "runeIdx"]) {
  const line = lines.findIndex((text) => text.includes("." + name));
  if (line < 0) throw Error("Missing hover target " + name);
  targets.push(`${file}:${line + 1}:${name}`);
}
probe(
  "hover",
  "--verbosity",
  "0",
  "--readable",
  "--no-any",
  "--docs",
  ...targets,
);
for (const [name, values] of Object.entries({ Runes, RecipeIds })) {
  probe(
    "eval",
    "--completions",
    "--limit",
    "3",
    "--contains",
    Object.keys(values).join(","),
    `import { ${name} } from "./recipes/schema"; ${name}./*|*/`,
  );
}
for (const module of ["generated", "schema"])
  probe("audit", `recipes/${module}.ts`, "--strict", "--top", "3");
