const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("expedition", {
  listen: (callback) => {
    ipcRenderer.on("frame", (_, frame) => callback(frame));
  },
});
