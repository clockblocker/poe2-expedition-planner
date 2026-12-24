import { join, resolve } from "node:path";
import { BUNDLES_DIR, FileLoader } from "pathofexile-dat/bundles.js";
import { readColumn, readDatFile, type Header } from "pathofexile-dat/dat.js";
import { Schema as S } from "effect";

// English PoE2 columns from poe-tool-dev/dat-schema v7 (createdAt 1798027214).
// Pin the layout locally so regeneration never depends on a moving network schema.
const text = { string: {} };
const int = { integer: { unsigned: false, size: 4 } };
const ref = { key: { foreign: true } };
const refs = { ...ref, array: true };
type Layout = {
  width: number;
  columns: Record<string, readonly [number, Header["type"]]>;
};
const tables = {
  Expedition2Runes: { width: 124, columns: { Id: [0, text] } },
  Expedition2Recipes: {
    width: 201,
    columns: {
      Id: [0, text],
      Runes: [8, refs],
      Description: [24, text],
      RuneCountRequired: [32, int],
      MinLevelReq: [36, int],
      MaxLevelReq: [40, int],
      Reward: [44, ref],
      RewardCount: [60, int],
      Category: [137, ref],
    },
  },
  Expedition2RunesWeights: {
    width: 57,
    columns: {
      RecipeRuneCount: [8, int],
      HighlightedRuneSlot: [12, int],
      HighlightedRune: [16, ref],
      MinAreaLevel: [32, int],
      MaxAreaLevel: [36, int],
    },
  },
  BaseItemTypes: { width: 365, columns: { Id: [0, text], Name: [32, text] } },
} satisfies Record<string, Layout>;
type Table = keyof typeof tables;

export function readTable(name: Table, bytes: Uint8Array) {
  const dat = readDatFile(".datc64", bytes);
  const { width, columns }: Layout = tables[name];
  if (dat.rowLength !== width)
    throw Error(
      `${name} row width changed from ${width} to ${dat.rowLength}. Review the pinned layout.`,
    );
  const fields = Object.entries(columns).map(([field, [offset, type]]) => ({
    field,
    values: readColumn({ offset, type }, dat),
  }));
  return Array.from({ length: dat.rowCount }, (_, i) =>
    Object.fromEntries(fields.map(({ field, values }) => [field, values[i]])),
  );
}

const row = S.Int.check(S.isGreaterThanOrEqualTo(0));
const raw = S.Struct({
  Expedition2Runes: S.NonEmptyArray(S.Struct({ Id: S.NonEmptyString })),
  BaseItemTypes: S.NonEmptyArray(S.Struct({ Id: S.String, Name: S.String })),
  Expedition2Recipes: S.NonEmptyArray(
    S.Struct({
      Id: S.NonEmptyString,
      Runes: S.NonEmptyArray(row),
      Description: S.String,
      RuneCountRequired: S.Int,
      MinLevelReq: S.Int,
      MaxLevelReq: S.Int,
      Reward: S.NullOr(row),
      RewardCount: S.Int,
      Category: row,
    }),
  ),
  Expedition2RunesWeights: S.NonEmptyArray(
    S.Struct({
      RecipeRuneCount: S.Int,
      HighlightedRuneSlot: S.Int,
      HighlightedRune: row,
      MinAreaLevel: S.Int,
      MaxAreaLevel: S.Int,
    }),
  ),
});

export function joinTables(input: unknown) {
  const data = S.decodeUnknownSync(raw)(input);
  const runes = data.Expedition2Runes.map((r) => r.Id);
  const recipes = data.Expedition2Recipes.map((r, row) => {
    const idx = r.Reward;
    const item = idx === null ? null : data.BaseItemTypes[idx];
    if (idx !== null && !item)
      throw Error(`${r.Id} references missing BaseItemTypes row ${idx}`);
    return {
      row,
      id: r.Id,
      size: r.RuneCountRequired,
      runeIdx: r.Runes,
      runes: r.Runes.map((n) => {
        if (!runes[n]) throw Error(`${r.Id} references missing rune ${n}`);
        return runes[n];
      }),
      reward: item ? { idx, id: item.Id, name: item.Name } : null,
      rewardCount: r.RewardCount,
      description: r.Description,
      category: r.Category,
      minLevel: r.MinLevelReq,
      maxLevel: r.MaxLevelReq,
    };
  });
  const runeWeights = data.Expedition2RunesWeights.map((w) => ({
    rune: w.HighlightedRune,
    pos: w.HighlightedRuneSlot,
    size: w.RecipeRuneCount,
    minLevel: w.MinAreaLevel,
    maxLevel: w.MaxAreaLevel,
  }));
  return { runes: Object.fromEntries(runes.entries()), recipes, runeWeights };
}

export async function extract(directory: string) {
  const game = resolve(directory);
  const manifest = Bun.file(resolve(game, "../../appmanifest_2694490.acf"));
  const steamBuild = (await manifest.exists())
    ? (/"buildid"\s+"(\d+)"/i.exec(await manifest.text())?.[1] ?? null)
    : null;
  const loader = await FileLoader.create({
    fetchFile: (name) => Bun.file(join(game, BUNDLES_DIR, name)).bytes(),
  });
  const hashes: Record<string, string> = {};
  const rows: Record<string, unknown> = {};
  for (const name of Object.keys(tables) as Table[]) {
    const bytes = await loader.getFileContents(`Data/Balance/${name}.datc64`);
    hashes[name] = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    rows[name] = readTable(name, bytes);
  }
  return {
    source: { format: 1, steamBuild, tables: hashes },
    ...joinTables(rows),
  };
}
