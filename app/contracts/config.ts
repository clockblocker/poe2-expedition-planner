import { Schema as S } from "effect";
import defaults from "../../data/settings.json";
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
export const Config = S.Struct({
  online: S.Boolean,
  league: S.String,
  prices: S.Record(S.String, bounded(0, 1e12)),
  explosives: S.Int.check(S.isBetween({ minimum: 0, maximum: 99 })),
  radius: distance,
  range: distance,
  seconds: bounded(0.05, 30),
  beam: S.Int.check(S.isBetween({ minimum: 1, maximum: 200 })),
  rareCurrencyMinSamples: S.optional(
    S.Int.check(S.isBetween({ minimum: 1, maximum: 10000 })),
  ),
  weights: S.Record(S.String, bounded(0, 100000)),
  rules: S.Array(S.Union([hazard, buff])),
}).check(
  S.makeFilter(({ weights }) => {
    const missing = Object.keys(defaults.weights).find(
      (name) => name !== "rareCurrency" && weights[name] === undefined,
    );
    return missing === undefined || "Missing weight " + missing;
  }),
);

export type Config = typeof Config.Type;
export const validate = S.decodeUnknownEffect(Config);
export const defaultConfig: Config = defaults;
export const minChestSamples = (config: Config) =>
  config.rareCurrencyMinSamples ?? defaults.rareCurrencyMinSamples;
