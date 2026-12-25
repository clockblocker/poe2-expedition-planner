import {
  BunFileSystem,
  BunHttpClient,
  BunRuntime,
  BunStdio,
} from "@effect/platform-bun";
import {
  Console,
  Effect,
  Layer,
  Logger,
  Ref,
  Schema,
  Stdio,
  Stream,
} from "effect";
import { isAction, type Action } from "../contracts/action";
import type { Display } from "../contracts/display";
import { makeFrameReader } from "./platform/reader";
import { makeSession } from "./session";
import { bounds, pressed } from "./platform/windows";

const input = Effect.gen(function* () {
  const io = yield* Stdio.Stdio;
  const args = yield* io.args;
  const smoke = args.includes("--smoke");
  const pending = yield* Ref.make(new Set<Action>());
  const enqueue = (command: Action) =>
    Ref.update(pending, (cmds) => new Set(cmds).add(command));
  if (!smoke) {
    yield* io.stdin.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.filter(isAction),
      Stream.runForEach(enqueue),
      Effect.tapError((error) =>
        Effect.logError("Command stream failed", error),
      ),
      Effect.ensuring(enqueue("quit")),
      Effect.forkScoped,
    );
  }
  return {
    demo: args.includes("--demo"),
    smoke,
    take: Ref.getAndSet(pending, new Set<Action>()),
  };
});

function readHotkeys(commands: ReadonlySet<Action>) {
  const keys = new Set(commands);
  if (pressed(0x78)) keys.add("quit");
  if (pressed(0x75)) keys.add("clear");
  if (pressed(0x74)) keys.add("plan");
  return keys;
}

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
function publisher(smoke: boolean) {
  let shown = false;
  return Effect.fnUntraced(function* (display: Display | null) {
    // Smoke runs emit one solved frame. Live runs send null once to hide the overlay.
    if (smoke && !display?.route.path.length) return false;
    if (display || shown) yield* Console.log(yield* encode(display));
    shown = !!display;
    return smoke;
  });
}

const run = Effect.gen(function* () {
  const { demo, smoke, take } = yield* input;
  const read = yield* makeFrameReader(demo);
  const session = yield* makeSession(demo);
  const publish = publisher(smoke);

  for (;;) {
    const commands = yield* take;
    if (commands.has("quit")) return;
    const reload = !demo && commands.has("reload") && (yield* session.reload);
    const frame = yield* read(reload);
    yield* session.update(frame);

    const rect = demo
      ? { x: 0, y: 0, width: 1280, height: 800 }
      : bounds(frame.pid);
    const actions = rect && !smoke ? readHotkeys(commands) : commands;
    if (actions.has("quit")) return;
    if (actions.has("clear")) yield* session.clear;
    if (actions.has("plan")) yield* session.plan;

    const display = yield* session.display(frame, rect);
    if (yield* publish(display)) return;
    yield* Effect.sleep(frame.active ? 15 : frame.chests.length ? 100 : 150);
  }
});

// Electron parses stdout as JSON lines. Route all diagnostic logs to stderr.
const platform = Layer.mergeAll(
  BunFileSystem.layer,
  BunHttpClient.layer,
  BunStdio.layer,
  Logger.layer([Logger.withConsoleError(Logger.formatSimple)]),
);
BunRuntime.runMain(
  run.pipe(
    Effect.scoped,
    Effect.tapCause(Effect.logError),
    Effect.provide(platform),
  ),
  { disableErrorReporting: true },
);
