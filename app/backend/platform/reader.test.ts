import { test, expect } from "bun:test";
import { Effect, Schema } from "effect";
import { ReadFramePayload, ReadFrameSuccess } from "../../../build/wire";
import { openReader, serialization } from "./reader";

test("reflect-cpp Effect RPC sends the area grid once and view data independently", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const api = yield* openReader(true);
        const first = yield* api.ReadFrame({ refresh: true });
        expect(first.terrain).toBeInstanceOf(Uint8Array);
        expect(first.terrain.length).toBe(64000);
        expect(first.terrain.every((byte) => byte === 255)).toBe(true);
        expect(first.targets[0].marker).toBe("EliteMarker");
        expect(first.stations[0].holes).toBe(10);
        const view = yield* api.ReadFrame({ refresh: false });
        expect(view.area).toBe(first.area);
        expect(view.updated).toBe(false);
        expect(view.terrain.length).toBe(0);
        const next = yield* api.ReadFrame({ refresh: true });
        expect(next.terrain.length).toBe(0);
        expect(next.relics).toEqual(first.relics);
        expect(first.terrain[0]).toBe(255);
      }),
    ),
  );
});

test("generated schemas enforce C++ field types and integer limits", async () => {
  const [fixture] = serialization
    .makeUnsafe()
    .decode(await Bun.file("build/fixture.bin").bytes());
  const frame = Schema.decodeUnknownSync(ReadFrameSuccess)(fixture);
  const accepts = Schema.is(ReadFrameSuccess);
  expect(Schema.is(ReadFramePayload)({ refresh: 1 })).toBe(false);
  expect(accepts({ ...frame, pid: 0xffffffff, remaining: -1 })).toBe(true);
  expect(accepts({ ...frame, pid: -1 })).toBe(false);
  expect(accepts({ ...frame, area: 0x100000000 })).toBe(false);
  expect(accepts({ ...frame, remaining: 0x80000000 })).toBe(false);
  expect(accepts({ ...frame, radius: NaN })).toBe(false);
  expect(accepts({ ...frame, terrain: "AAqA/w==" })).toBe(false);
});

test("the generated MessagePack codec preserves bytes across fragmented and coalesced replies", async () => {
  const parser = serialization.makeUnsafe();
  const [fixture] = parser.decode(await Bun.file("build/fixture.bin").bytes());
  const codec = serialization.codecFor(ReadFrameSuccess);
  const frame = Schema.decodeUnknownSync(codec)(fixture);
  const terrain = Uint8Array.of(0, 10, 128, 255);
  const payload = Schema.encodeSync(codec)({ ...frame, terrain });
  const reply = parser.encode(payload);
  const pong = parser.encode({ _tag: "Pong" });
  if (!(reply instanceof Uint8Array && pong instanceof Uint8Array))
    throw Error("Expected binary MessagePack");
  const pair = Buffer.concat([reply, pong]);
  // Each position includes either a partial reply, a complete reply plus
  // part of another, or a split exactly on the message boundary.
  for (let i = 1; i < pair.length; i++) {
    const stream = serialization.makeUnsafe();
    const prefix = Uint8Array.from(pair.subarray(0, i));
    const first = stream.decode(prefix);
    prefix.fill(0);
    const all = [...first, ...stream.decode(pair.subarray(i))];
    expect(all.length).toBe(2);
    expect(Schema.decodeUnknownSync(codec)(all[0]).terrain).toEqual(terrain);
    expect(all[1]).toEqual({ _tag: "Pong" });
  }
});
