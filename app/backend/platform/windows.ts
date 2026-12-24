import { dlopen, ptr } from "bun:ffi";
const api = dlopen("user32.dll", {
  GetForegroundWindow: { args: [], returns: "ptr" },
  GetWindowThreadProcessId: { args: ["ptr", "ptr"], returns: "u32" },
  GetClientRect: { args: ["ptr", "ptr"], returns: "i32" },
  ClientToScreen: { args: ["ptr", "ptr"], returns: "i32" },
  GetAsyncKeyState: { args: ["i32"], returns: "i16" },
  SetThreadDpiAwarenessContext: { args: ["i64"], returns: "ptr" },
}).symbols;
const pid = new Uint32Array(1),
  pos = new Int32Array(2),
  rect = new Int32Array(4);
export function bounds(game: number) {
  if (!game) return null;
  const hwnd = api.GetForegroundWindow();
  if (!hwnd || !api.GetWindowThreadProcessId(hwnd, ptr(pid)) || pid[0] !== game)
    return null;
  pos.fill(0);
  const prev = api.SetThreadDpiAwarenessContext(-4n);
  try {
    if (
      !api.GetClientRect(hwnd, ptr(rect)) ||
      !api.ClientToScreen(hwnd, ptr(pos)) ||
      rect[2] <= 0 ||
      rect[3] <= 0
    )
      return null;
    return { x: pos[0], y: pos[1], width: rect[2], height: rect[3] };
  } finally {
    if (prev) api.SetThreadDpiAwarenessContext(BigInt(prev));
  }
}
const down = new Set<number>();
export function pressed(key: number) {
  const isDown = !!(api.GetAsyncKeyState(key) & 0x8000);
  const edge = isDown && !down.has(key);
  if (isDown) down.add(key);
  else down.delete(key);
  return edge;
}
