import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Schema as S } from "effect";
import { catalogRules } from "../rules";
import { extract } from "./extract";

const snapshot = new URL(
  "../../data/expedition2_recipes.json",
  import.meta.url,
);
const generated = new URL("../generated.ts", import.meta.url);
const root = join(import.meta.dir, "../..");
const build = join(root, "build");
const generator = join(
  build,
  process.platform === "win32" ? "cataloggen.exe" : "cataloggen",
);

function run(command: string[]) {
  const result = Bun.spawnSync(command, {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (!result.success)
    throw Error(`${command[0]} failed with exit code ${result.exitCode}`);
}

export async function buildGenerator() {
  if (!(await Bun.file(join(build, "CMakeCache.txt")).exists()))
    run(["bun", "run", "configure"]);
  run(["cmake", "--build", build, "--target", "cataloggen", "--parallel", "2"]);
}

export async function render(input: unknown) {
  const dir = await mkdtemp(join(build, "catalog-"));
  try {
    const source = join(dir, "snapshot.json");
    const output = join(dir, "bindings.ts");
    await Bun.write(source, JSON.stringify(input));
    run([generator, source, output]);

    // A patch may add IDs unknown to the checked-in module. Decode with
    // this candidate's enums and the same relationship checks as the app.
    const candidate: typeof import("../generated") = await import(
      pathToFileURL(output).href
    );
    const data = S.decodeUnknownSync(candidate.Catalog.check(catalogRules), {
      onExcessProperty: "error",
    })(input);
    const json = JSON.stringify(data, null, 1) + "\n";
    const hash = new Bun.CryptoHasher("sha256").update(json).digest("hex");
    const bindings = (await Bun.file(output).text()).replaceAll("\r\n", "\n");
    const code = `// SHA-256 of the canonical catalog: ${hash}\n${bindings.trimEnd()}\n`;
    return { json, code, data };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  const [mode = "--generate", game, ...rest] = Bun.argv.slice(2);
  const live = mode === "--update" || mode === "--verify";
  if (
    rest.length ||
    (!live && (game || !["--generate", "--check"].includes(mode)))
  )
    throw Error(
      "Use --generate, --check, --update [game directory] or --verify [game directory]",
    );
  const local = (
    await Bun.file(snapshot)
      .text()
      .catch((error) => {
        if (mode === "--update" && error.code === "ENOENT") return "";
        throw error;
      })
  ).replaceAll("\r\n", "\n");
  const source = live
    ? await extract(
        game ??
          Bun.env.POE2_DIR ??
          "C:/Program Files (x86)/Steam/steamapps/common/Path of Exile 2",
      )
    : JSON.parse(local);
  await buildGenerator();
  const { json, code, data } = await render(source);
  if (mode === "--verify" || mode === "--check") {
    if (local !== json)
      throw Error(
        "Snapshot differs. Review the game build and run bun run recipes:update.",
      );
    if ((await Bun.file(generated).text()).replaceAll("\r\n", "\n") !== code)
      throw Error("Stale recipe schemas. Run bun run recipes:generate.");
  } else {
    if (live) await Bun.write(snapshot, json);
    await Bun.write(generated, code);
  }
  console.log(
    `Steam build ${data.source.steamBuild ?? "unknown"} · ${Object.keys(data.runes).length} runes · ${data.recipes.length} recipes · ${data.runeWeights.length} rules`,
  );
}
if (import.meta.main) await main();
