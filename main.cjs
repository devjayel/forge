const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");
const { spawn } = require("child_process");
const scanner = require("./scanner.cjs");

let mainWindow;

const RESULT_PAGE_MAX = 500;
const DEFAULT_MAX_RESULTS = 5000;
const PROGRESS_INTERVAL_MS = 120;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 780,
        minWidth: 940,
        minHeight: 560,
        backgroundColor: "#0b1017",
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    mainWindow.once("ready-to-show", () => mainWindow.show());

    // The scanner UI is entirely local; never let it navigate away.
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        shell.openExternal(url);
        return { action: "deny" };
    });

    const isDev = !app.isPackaged;
    mainWindow.loadURL(
        isDev
            ? "http://localhost:5173" // Vite dev server
            : pathToFileURL(path.join(__dirname, "dist", "index.html")).toString() // Production build
    );
}

/* --------------------------------------------------------------- helpers */

class RequestError extends Error {}

/** Accepts decimal or 0x-prefixed hex, returns a number. */
function parseNumber(raw) {
    if (typeof raw === "number") {
        if (!Number.isFinite(raw)) throw new RequestError("Value must be a number.");
        return raw;
    }
    const text = String(raw ?? "").trim();
    if (!text) throw new RequestError("Enter a value to scan for.");
    const value = /^[+-]?0x[0-9a-f]+$/i.test(text) ? parseInt(text, 16) : Number(text);
    if (!Number.isFinite(value)) throw new RequestError(`"${text}" is not a valid number.`);
    return value;
}

function parseValueForType(type, raw) {
    if (!(type in scanner.TYPE_SIZE)) throw new RequestError(`Unsupported value type: ${type}`);
    const value = parseNumber(raw);
    if (type === "int32") {
        if (value < -2147483648 || value > 2147483647) {
            throw new RequestError("32-bit integers must be between -2147483648 and 2147483647.");
        }
        return Math.trunc(value);
    }
    if (type === "int64") {
        if (!Number.isSafeInteger(value)) {
            throw new RequestError("64-bit integers must be whole numbers within the safe integer range.");
        }
        return value;
    }
    return value;
}

/** Throttled scan progress, forwarded to the renderer. */
function makeProgressReporter() {
    let last = 0;
    return (payload) => {
        const now = Date.now();
        if (now - last < PROGRESS_INTERVAL_MS) return;
        last = now;
        mainWindow?.webContents.send("scan:progress", payload);
    };
}

/* ------------------------------------------------------------------- IPC */

ipcMain.handle("scanner:env", () => ({
    elevated: scanner.isElevated(),
    supported: scanner.isSupported(),
    platform: process.platform,
    isDev: !app.isPackaged,
}));

ipcMain.handle("scanner:processes", () => {
    try {
        return { ok: true, processes: scanner.listProcesses() };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:attach", (_event, pid) => {
    try {
        return scanner.attach(pid);
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:detach", (_event, pid) => {
    try {
        return scanner.detach(pid);
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:firstScan", async (_event, payload = {}) => {
    const { pid, type, value, writableOnly = true, maxResults = DEFAULT_MAX_RESULTS } = payload;
    try {
        const session = scanner.getSession(pid);
        const parsed = parseValueForType(type, value);
        const result = await scanner.firstScan(
            session,
            {
                type,
                value: parsed,
                writableOnly,
                maxResults: Math.min(Math.max(Number(maxResults) || DEFAULT_MAX_RESULTS, 1), 500000),
            },
            makeProgressReporter()
        );
        return { ok: true, ...result, value: parsed, type };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:nextScan", (_event, payload = {}) => {
    const { pid, mode = "exact", value } = payload;
    try {
        const session = scanner.getSession(pid);
        const type = session.type;
        if (!type) throw new RequestError("Run a first scan before filtering.");
        const needsValue = mode === "exact";
        const result = scanner.nextScan(session, {
            type,
            mode,
            value: needsValue ? parseValueForType(type, value) : undefined,
        });
        return { ok: true, ...result, type };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:results", (_event, payload = {}) => {
    const { pid, offset = 0, limit = RESULT_PAGE_MAX, refresh = true } = payload;
    try {
        const session = scanner.getSession(pid);
        if (refresh) scanner.refreshResults(session);
        const total = session.results.length;
        const start = Math.min(Math.max(Number(offset) || 0, 0), total);
        const end = Math.min(start + Math.min(Math.max(Number(limit) || RESULT_PAGE_MAX, 1), RESULT_PAGE_MAX), total);
        return {
            ok: true,
            total,
            offset: start,
            truncated: session.truncated,
            type: session.type,
            writable: session.writable,
            rows: session.results.slice(start, end).map((row, i) => ({
                index: start + i,
                address: row.address,
                value: row.value,
                previous: row.previous,
            })),
        };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:write", (_event, payload = {}) => {
    const { pid, address, value } = payload;
    try {
        const session = scanner.getSession(pid);
        const type = session.type;
        if (!type) throw new RequestError("No scan type available for this process.");
        const parsed = parseValueForType(type, value);
        const result = scanner.writeValue(session, address, type, parsed);
        if (!result.ok) return result;
        return { ok: true, value: scanner.readValue(session, address, type), type };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

ipcMain.handle("scanner:relaunchElevated", () => {
    if (process.platform !== "win32") {
        return { ok: false, error: "Elevation shortcut is Windows only." };
    }
    const quote = (text) => `'${String(text).replace(/'/g, "''")}'`;
    const args = app.isPackaged ? [] : [app.getAppPath()];
    const argumentList = args.map(quote).join(",");
    const command = `Start-Process -FilePath ${quote(process.execPath)} -ArgumentList ${argumentList} -Verb RunAs`;

    try {
        spawn("powershell.exe", ["-NoProfile", "-Command", command], {
            detached: true,
            stdio: "ignore",
        }).unref();
        setTimeout(() => app.quit(), 400);
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

/* ------------------------------------------------------------- lifecycle */

app.on("ready", createWindow);

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
        app.quit();
    }
});

app.on("will-quit", () => {
    scanner.detachAll();
});
