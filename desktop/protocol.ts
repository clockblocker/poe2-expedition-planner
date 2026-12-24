import type { Display } from "../app/contracts/display";

// One frame in flight, plus the newest pending update. The renderer grants the
// first slot after installing its listener and subsequent slots after a commit.
export function frameQueue(send: (frame: Display) => void) {
  let available = false;
  let latest: Display | null = null;
  function flush() {
    if (!available || !latest) return;
    available = false;
    const frame = latest;
    latest = null;
    send(frame);
  }
  return {
    ready() {
      available = true;
      flush();
    },
    push(frame: Display | null) {
      latest = frame;
      flush();
    },
  };
}

// A clean backend close and a verified render can arrive in either order.
export function smokeResult(exit: (code: number) => void) {
  let closed = false;
  let rendered = false;
  function finish() {
    if (closed && rendered) exit(0);
  }
  return {
    close(code: number | null, received: boolean) {
      if (code !== 0 || !received) return exit(code || 1);
      closed = true;
      finish();
    },
    verify(ok: boolean) {
      if (!ok) return exit(1);
      rendered = true;
      finish();
    },
  };
}
