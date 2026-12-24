const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  screen,
  shell,
  nativeImage,
  dialog,
} = require("electron");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const root = path.resolve(__dirname, "..");
const demo = process.argv.includes("--demo");
const smoke = process.argv.includes("--smoke");
let child,
  tray,
  win,
  closing = false;
function command(s) {
  if (child?.stdin.writable) child.stdin.write(s + "\n");
}
function start() {
  win = new BrowserWindow({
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
      preload: path.join(__dirname, "preload.cjs"),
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
  win.on("closed", () => app.quit());
  win.webContents.on("did-finish-load", () => {
    child = spawn("bun", ["app/backend.ts", ...(demo ? ["--demo"] : [])], {
      cwd: root,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let last = "",
      err = "";
    child.stderr.on("data", (chunk) => {
      err = (err + chunk).slice(-1800);
      console.error(String(chunk));
    });
    child.on("error", (e) => {
      console.error(e);
      app.exit(1);
    });
    child.on("exit", (code) => {
      if (closing) return;
      if (code && !smoke)
        dialog.showErrorBox("Expedition reader stopped", err || "Exit " + code);
      app.exit(code || 0);
    });
    const reader = createInterface({ input: child.stdout });
    reader.on("line", (line) => {
      if (closing || win.isDestroyed()) return;
      const frame = JSON.parse(line);
      if (!frame) {
        win.hide();
        return;
      }
      if (!demo) {
        const bounds = screen.screenToDipRect(null, frame.bounds);
        const key = JSON.stringify(bounds);
        if (key !== last) {
          win.setBounds(bounds);
          last = key;
        }
      }
      win.webContents.send("frame", frame);
      if (!smoke && !win.isVisible()) win.showInactive();
    });
    if (smoke) {
      const verify = setInterval(async () => {
        const ready = await win.webContents.executeJavaScript(
          "document.querySelectorAll('[data-step]').length===3 && document.body.innerText.includes('Perfect Jeweller') && document.body.innerText.includes('222')",
        );
        if (ready) {
          clearInterval(verify);
          console.log("React overlay verified");
          app.quit();
        }
      }, 200);
      setTimeout(() => app.exit(2), 15000).unref();
    }
  });
  win.loadFile(path.join(__dirname, "index.html"));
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
