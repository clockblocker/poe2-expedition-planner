import { Effect, Schema } from "effect";
import { RpcClient, type RpcMessage, type RpcSerialization } from "effect/rpc";
import { encode, decodeMultiStream } from "@msgpack/msgpack";
import { ReaderApi } from "../build/wire";

// Only one unary read can be in flight. Pipe backpressure prevents a backlog
// of obsolete views while loading a new area or transferring the terrain.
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
    const responses = decodeMultiStream(proc.stdout);
    const protocol = yield* RpcClient.Protocol.make((write) =>
      Effect.succeed({
        supportsAck: false,
        supportsTransferables: false,
        codecFor: Schema.toCodecIso as RpcSerialization.CodecFor,
        send: (id, request) =>
          Effect.gen(function* () {
            if (request._tag !== "Request") return;
            const reply = yield* Effect.promise(async () => {
              proc.stdin.write(encode(request, { ignoreUndefined: true }));
              await proc.stdin.flush();
              const message = await responses.next();
              if (message.done) throw new Error("Reader closed the pipe");
              return message.value as RpcMessage.FromServerEncoded;
            });
            yield* write(id, reply);
          }),
      }),
    );
    return yield* RpcClient.make(ReaderApi, { disableTracing: true }).pipe(
      Effect.provideService(RpcClient.Protocol, protocol),
    );
  });
