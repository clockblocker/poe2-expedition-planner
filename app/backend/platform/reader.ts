import { Clock, Data, Effect, Schedule } from "effect";
import { RpcClient, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";
import { Api, makeMsgPackSerialization } from "../../../build/wire";

export const serialization = makeMsgPackSerialization({
  // Allow a 64 MiB grid plus the RPC envelope and encounter data.
  maxBufferSize: 72 * 1024 * 1024,
});

export const openReader = (demo: boolean) =>
  Effect.gen(function* () {
    const proc = yield* Effect.acquireRelease(
      Effect.try(() =>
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
        Effect.tryPromise(async () => {
          await p.stdin.end();
        }).pipe(
          Effect.catch((error) =>
            Effect.logDebug("Reader stdin closed", error),
          ),
          Effect.ensuring(Effect.sync(() => p.kill())),
        ),
    );
    const socket = yield* Socket.fromTransformStream(
      Effect.succeed({
        readable: proc.stdout,
        writable: new WritableStream<Uint8Array>({
          async write(bytes) {
            await proc.stdin.write(bytes);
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

class IncompatibleReader extends Data.TaggedError("IncompatibleReader")<{
  version: number;
}> {}

export const makeFrameReader = (demo: boolean) =>
  Effect.gen(function* () {
    const api = yield* openReader(demo);
    let next = 0;
    return Effect.fnUntraced(function* (force: boolean) {
      const refresh = force || (yield* Clock.currentTimeMillis) >= next;
      const frame = yield* api.ReadFrame({ refresh });
      if (frame.version !== 1)
        return yield* new IncompatibleReader({ version: frame.version });
      if (frame.updated) {
        const interval = frame.chests.length
          ? 120
          : frame.pid || demo
            ? 250
            : 2000;
        next = (yield* Clock.currentTimeMillis) + interval;
      }
      return frame;
    });
  });
