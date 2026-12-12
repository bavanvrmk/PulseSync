const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame && location.href === "https://app.pulsesync.studio/index.html") {
  contextBridge.exposeInMainWorld("reevedMac", {
    send: message => ipcRenderer.send("command", message),
    listen: callback => ipcRenderer.on("event", (_, data) => callback(data))
  });
}
