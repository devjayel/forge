const { contextBridge, ipcRenderer } = require("electron");

/**
 * The renderer never touches Node or the Win32 API directly — everything goes
 * through these narrow, validated IPC calls.
 */
contextBridge.exposeInMainWorld("scanner", {
    env: () => ipcRenderer.invoke("scanner:env"),
    listProcesses: () => ipcRenderer.invoke("scanner:processes"),
    attach: (pid) => ipcRenderer.invoke("scanner:attach", pid),
    detach: (pid) => ipcRenderer.invoke("scanner:detach", pid),
    firstScan: (options) => ipcRenderer.invoke("scanner:firstScan", options),
    nextScan: (options) => ipcRenderer.invoke("scanner:nextScan", options),
    results: (options) => ipcRenderer.invoke("scanner:results", options),
    write: (options) => ipcRenderer.invoke("scanner:write", options),
    relaunchElevated: () => ipcRenderer.invoke("scanner:relaunchElevated"),
    /** Returns an unsubscribe function. */
    onProgress: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on("scan:progress", listener);
        return () => ipcRenderer.removeListener("scan:progress", listener);
    },
});
