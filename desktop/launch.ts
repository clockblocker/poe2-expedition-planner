import { createRequire } from "node:module";
const binary = createRequire(import.meta.url)("electron") as string;
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const proc = Bun.spawn([binary, ".", ...process.argv.slice(2)], {
  env,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await proc.exited);
