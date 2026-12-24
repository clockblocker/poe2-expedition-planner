import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  screen,
  shell,
  nativeImage,
  dialog,
} from "electron";
import * as path from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { Action } from "../app/contracts/action";
import { decodeFrame, type Display } from "../app/contracts/display";
import { frameQueue, smokeResult } from "./protocol";
const root = app.getAppPath();
const smoke = process.argv.includes("--smoke");
const demo = smoke || process.argv.includes("--demo");
let child: ChildProcessWithoutNullStreams | undefined;
let tray: Tray | undefined;
let closing = false;
function command(action: Action) {
  if (child?.stdin.writable) child.stdin.write(action + "\n");
}
function start() {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    frame: demo,
    transparent: !demo,
    hasShadow: demo,
    alwaysOnTop: !demo,
    focusable: demo,
    resizable: demo,
    skipTaskbar: !demo,
    backgroundColor: demo ? "#0c161b" : "#00000000",
    title: "Expedition Planner",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(root, "build", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      offscreen: smoke,
    },
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  if (!demo) {
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, "screen-saver");
  }
  if (!smoke) {
    const icon = nativeImage.createFromPath(process.execPath);
    tray = new Tray(
      icon.isEmpty()
        ? nativeImage.createFromDataURL(
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==",
          )
        : icon,
    );
    tray.setToolTip("Expedition planner");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Calculate route    F5", click: () => command("plan") },
        { label: "Clear route    F6", click: () => command("clear") },
        { type: "separator" },
        {
          label: "Open settings",
          enabled: !demo,
          click: () => shell.openPath(path.join(root, "settings.json")),
        },
        {
          label: "Reload settings",
          enabled: !demo,
          click: () => command("reload"),
        },
        { label: "Exit    F9", click: () => app.quit() },
      ]),
    );
  }
  let last = "";
  let sent = false;
  let received = false;
  const result = smokeResult((code) => {
    if (code === 0) console.log("React overlay verified");
    else console.error("Overlay verification failed");
    closing = true;
    if (code !== 0) child?.kill();
    app.exit(code);
  });
  const queue = frameQueue((frame: Display) => {
    if (!demo) {
      const bounds = screen.screenToDipRect(null, frame.bounds);
      const key = JSON.stringify(bounds);
      if (key !== last) {
        win.setBounds(bounds);
        last = key;
      }
    }
    sent = true;
    win.webContents.send("frame", frame);
    if (!smoke && !win.isVisible()) win.showInactive();
  });
  win.webContents.ipc.on("ready", () => {
    if (closing || win.isDestroyed()) return;
    if (smoke && sent) {
      void win.webContents
        .executeJavaScript(
          "document.querySelectorAll('[data-step]').length===3 && document.body.innerText.includes('Perfect Jeweller') && document.querySelector('.value')?.textContent === '222 ex'",
        )
        .then(
          (ok) => result.verify(ok === true),
          () => result.verify(false),
        );
    } else queue.ready();
  });
  if (smoke)
    setTimeout(() => {
      console.error("Timed out waiting for overlay verification");
      result.verify(false);
    }, 15000).unref();
  win.on("closed", () => {
    if (closing) return;
    if (smoke) result.verify(false);
    else app.quit();
  });
  win.webContents.once("did-finish-load", () => {
    child = spawn(
      "bun",
      [
        "app/backend/main.ts",
        ...(demo ? ["--demo"] : []),
        ...(smoke ? ["--smoke"] : []),
      ],
      {
        cwd: root,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let err = "";
    child.stderr.on("data", (chunk) => {
      err = (err + chunk).slice(-1800);
      console.error(String(chunk));
    });
    child.stdin.on("error", (error) => {
      if (!closing) console.error("Backend command pipe closed", error);
    });
    child.on("error", (e) => {
      console.error(e);
      app.exit(1);
    });
    // "close" waits for stdout to drain, including a one-frame smoke replay.
    child.on("close", (code) => {
      if (closing) return;
      if (smoke) return result.close(code, received);
      if (code !== 0)
        dialog.showErrorBox("Expedition reader stopped", err || "Exit " + code);
      app.exit(code ?? 1);
    });
    const reader = createInterface({ input: child.stdout });
    reader.on("line", (line) => {
      if (closing || win.isDestroyed()) return;
      let frame: Display | null;
      try {
        frame = decodeFrame(line);
      } catch (error) {
        console.error("Invalid display frame", error);
        frame = null;
        if (smoke) return result.verify(false);
      }
      if (!frame) win.hide();
      else received = true;
      queue.push(frame);
    });
  });
  return win.loadFile(path.join(root, "desktop", "index.html"));
}
app.on("before-quit", () => {
  closing = true;
  command("quit");
  child?.stdin.end();
});
app.on("will-quit", () => {
  closing = true;
  child?.kill();
  tray?.destroy();
});
app
  .whenReady()
  .then(start)
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
