import { Effect, FileSystem } from "effect";

export function memoryFiles(files: Map<string, string>) {
  return FileSystem.layerNoop({
    exists: (path) => Effect.succeed(files.has(path)),
    readFileString: (path) => Effect.succeed(files.get(path)!),
    makeTempFileScoped: () => Effect.succeed("tmp"),
    writeFileString: (path, text) =>
      Effect.sync(() => {
        files.set(path, text);
      }),
    rename: (from, to) =>
      Effect.sync(() => {
        files.set(to, files.get(from)!);
        files.delete(from);
      }),
  });
}
