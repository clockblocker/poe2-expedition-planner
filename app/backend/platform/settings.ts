import { Effect, FileSystem, Schema as S } from "effect";
import { Config, defaultConfig } from "../../contracts/config";

const settings = S.fromJsonString(Config, { space: 2 });

export const loadConfig = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = "settings.json";
  if (!(yield* fs.exists(path))) {
    const json = yield* S.encodeEffect(settings)(defaultConfig);
    yield* fs.writeFileString(path, json, { flag: "wx" });
    return defaultConfig;
  }
  return yield* S.decodeEffect(settings)(yield* fs.readFileString(path));
});
