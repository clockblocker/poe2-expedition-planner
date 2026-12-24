import { Effect, Schedule } from "effect";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import { Packr, Unpackr } from "msgpackr";
import { Api, msgPackSerialization } from "../build/wire";

// The grid alone can be 64 MiB. Keep a little headroom for the RPC envelope
// and encounter data. Each connection owns its parser and unfinished suffix.
const maxBufferSize = 72 * 1024 * 1024;
export const serialization = msgPackSerialization(() => {
  const writer = new Packr({ useRecords: false, encodeUndefinedAsNil: true });
  const reader = new Unpackr({ useRecords: false, copyBuffers: true });
  let pending = new Uint8Array(0);
  let used = 0;
  return {
    encode: (message) => writer.pack(message),
    decode(input) {
      if (typeof input === "string") throw new TypeError("Expected bytes");
      if (!input.length) return [];
      const size = used + input.length;
      if (size > maxBufferSize)
        throw new RpcSerialization.MaxBufferSizeExceeded({ maxBufferSize });
      if (pending.length < size) {
        const next = new Uint8Array(
          Math.min(maxBufferSize, Math.max(size, used * 2)),
        );
        next.set(pending.subarray(0, used));
        pending = next;
      }
      pending.set(input, used);
      used = 0;
      const messages: unknown[] = [];
      try {
        reader.unpackMultiple(pending.subarray(0, size), (message) => {
          messages.push(message);
        });
      } catch (error) {
        const partial = error as {
          incomplete?: boolean;
          lastPosition?: number;
        };
        if (!partial.incomplete || partial.lastPosition === undefined)
          throw error;
        // A single read can end halfway through the next response.
        pending.copyWithin(0, partial.lastPosition, size);
        used = size - partial.lastPosition;
      }
      if (!used && pending.length > 1024 * 1024) pending = new Uint8Array(0);
      return messages;
    },
  };
});

export const openReader = (demo: boolean) =>
  Effect.gen(function* () {
    const proc = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.spawn(
          ["build/expedition-reader.exe", ...(demo ? ["--demo"] : [])],
          {
            stdin: "pipe",
            stdout: "pipe",
            stderr: "inherit",
            windowsHide: true,
          },
        ),
      ),
      (p) =>
        Effect.sync(() => {
          p.stdin.end();
          p.kill();
        }),
    );
    const socket = yield* Socket.fromTransformStream(
      Effect.succeed({
        readable: proc.stdout,
        writable: new WritableStream<Uint8Array>({
          async write(bytes) {
            proc.stdin.write(bytes);
            await proc.stdin.flush();
          },
        }),
      }),
    );
    // A closed subprocess pipe cannot be reconnected.
    const protocol = yield* RpcClient.makeProtocolSocket({
      retryPolicy: Schedule.recurs(0),
    }).pipe(
      Effect.provideService(Socket.Socket, socket),
      Effect.provideService(RpcSerialization.RpcSerialization, serialization),
    );
    return yield* RpcClient.make(Api, { disableTracing: true }).pipe(
      Effect.provideService(RpcClient.Protocol, protocol),
    );
  });
