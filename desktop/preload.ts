import { contextBridge, ipcRenderer } from "electron";
import type { Display, OverlayBridge } from "../app/contracts/display";
contextBridge.exposeInMainWorld("expedition", {
  listen: (callback) => {
    const receive = (_: unknown, frame: Display) => callback(frame);
    ipcRenderer.on("frame", receive);
    return () => {
      ipcRenderer.removeListener("frame", receive);
    };
  },
  ready: () => ipcRenderer.send("ready"),
} satisfies OverlayBridge);
