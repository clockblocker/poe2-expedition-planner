import { Schema as S } from "effect";
import defaults from "../data/settings.json";
const bounded = (low: number, high: number) =>
  S.Finite.check(S.isBetween({ minimum: low, maximum: high }));
const distance = S.Union([S.Literal(0), bounded(2, 600)]);
const Rule = S.Struct({
  key: S.String,
  label: S.String,
  patterns: S.Array(S.String),
});
const hazard = S.Struct({ ...Rule.fields, avoid: S.Boolean });
const buff = S.Struct({
  ...Rule.fields,
  monsters: S.Boolean,
  chests: S.Boolean,
  multiply: bounded(0, 10),
  increase: bounded(0, 10),
});
const shape = S.Struct({
  online: S.Boolean,
  league: S.String,
  prices: S.Record(S.String, bounded(0, 1e12)),
  explosives: S.Int.check(S.isBetween({ minimum: 0, maximum: 99 })),
  radius: distance,
  range: distance,
  seconds: bounded(0.05, 30),
  beam: S.Int.check(S.isBetween({ minimum: 1, maximum: 200 })),
  weights: S.Record(S.String, bounded(0, 100000)),
  rules: S.Array(S.Union([hazard, buff])),
});
export type Config = typeof shape.Type;
export function validate(data: unknown) {
  const cfg = S.decodeUnknownSync(shape)(data);
  for (const name of Object.keys(defaults.weights))
    if (cfg.weights[name] === undefined) throw Error("Missing weight " + name);
  return cfg;
}
export const defaultConfig = validate(defaults);
export async function loadConfig() {
  const file = Bun.file("settings.json");
  if (!(await file.exists()))
    await Bun.write(file, JSON.stringify(defaultConfig, null, 2));
  return validate(await file.json());
}
