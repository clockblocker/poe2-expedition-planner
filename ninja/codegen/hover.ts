import { dirname, join } from "node:path";
import reference from "../reference.json";

// TypeProbe 5 uses the TS 7.0 snapshot protocol. Reuse the compiler in @effect/tsgo.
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
probe("audit", "ninja/generated.ts", "--strict", "--top", "1");
probe(
  "hover",
  "--verbosity",
  "0",
  "--readable",
  "--no-any",
  "--docs",
  "ninja/generated.ts:makeClient",
  "ninja/client.test.ts:client",
  "ninja/client.test.ts:exchange",
  "ninja/client.test.ts:stash",
  "app/market/quotes.ts:overview",
);
for (const method of ["exchange", "stash"] as const) {
  probe(
    "eval",
    "--completions",
    "--contains",
    reference[method].categories.join(","),
    `import type { NinjaClient } from "./ninja/generated";
     declare const client: NinjaClient;
     client.${method}({league: "Standard", type: "/*|*/"})`,
  );
}
