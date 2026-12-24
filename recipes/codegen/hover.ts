import { dirname, join } from "node:path";
import { RecipeIds, Runes } from "../generated";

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
const reflect = Bun.argv.includes("--reflect");
const modulePath = reflect ? "build/recipes" : "recipes/generated";
const targets = [
  "recipes/generated.ts:RecipeIds",
  "recipes/generated.ts:Slot5PerfectJewellersOrb1",
  "recipes/generated.ts:Prismatic",
  "recipes/catalog.ts:catalog",
  "recipes/catalog.ts:recipeById",
  "recipes/catalog.test.ts:jewel",
  "app/prices.ts:offers",
];
if (reflect) {
  // Probe member docs at call sites. Computed keys aren't named declarations.
  const file = "contract/compare.ts";
  const lines = (await Bun.file(file).text()).split("\n");
  targets.length = 0;
  for (const name of ["Slot5PerfectJewellersOrb1", "Prismatic", "runeIdx"]) {
    const line = lines.findIndex((text) => text.includes("." + name));
    if (line < 0) throw Error("Missing hover target " + name);
    targets.push(`${file}:${line + 1}:${name}`);
  }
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
  const schema = name === "Runes" ? "RuneName" : "RecipeId";
  const access = reflect ? schema + ".enums" : name;
  probe(
    "eval",
    "--completions",
    "--limit",
    "3",
    "--contains",
    Object.keys(values).join(","),
    `import { ${reflect ? schema : name} } from "./${modulePath}"; ${access}./*|*/`,
  );
}
// The standalone emitter is experimental. Report its sizes alongside the app's strict gate.
probe(
  "audit",
  modulePath + ".ts",
  ...(reflect ? [] : ["--strict"]),
  "--top",
  "3",
);
