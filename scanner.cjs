"use strict";

/**
 * Process-memory scanner engine (Windows only).
 *
 * Talks to kernel32/psapi through koffi (FFI, no native build step) and exposes
 * a Cheat-Engine-style workflow: enumerate processes, attach, first scan,
 * next scan, read and write values.
 *
 * Runs in the Electron main process. Handles are kept open per process id.
 */

const koffi = require("koffi");

const TYPE_SIZE = { int32: 4, int64: 8, float: 4, double: 8 };

const PROCESS_QUERY_INFORMATION = 0x0400;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const PROCESS_VM_READ = 0x0010;
const PROCESS_VM_WRITE = 0x0020;
const PROCESS_VM_OPERATION = 0x0008;

const MEM_COMMIT = 0x1000;
const PAGE_GUARD = 0x100;

const WRITABLE_PROTECTIONS = [0x04, 0x08, 0x40, 0x80]; // RW, WC, ERW, EWC
const READABLE_PROTECTIONS = [0x02, 0x04, 0x08, 0x20, 0x40, 0x80]; // + readonly, execute-read

const CHUNK_SIZE = 1024 * 1024;
const FALLBACK_PIECE = 64 * 1024;
const MAX_ADDRESS_64 = 0x7fffffffffff;
const MAX_ADDRESS_32 = 0x7fffffff;

let native = null;

/** Loads the Win32 API surface once. Throws on non-Windows platforms. */
function loadNative() {
    if (native) return native;

    if (process.platform !== "win32") {
        throw new Error("Memory scanning is only supported on Windows.");
    }

    const kernel32 = koffi.load("kernel32.dll");
    const psapi = koffi.load("psapi.dll");
    const shell32 = koffi.load("shell32.dll");

    const MEMORY_BASIC_INFORMATION = koffi.struct("MEMORY_BASIC_INFORMATION", {
        BaseAddress: "uint64",
        AllocationBase: "uint64",
        AllocationProtect: "uint32",
        __alignment1: "uint32",
        RegionSize: "uint64",
        State: "uint32",
        Protect: "uint32",
        Type: "uint32",
        __alignment2: "uint32",
    });

    native = {
        kernel32,
        OpenProcess: kernel32.func(
            "void *OpenProcess(uint32 dwDesiredAccess, int bInheritHandle, uint32 dwProcessId)"
        ),
        CloseHandle: kernel32.func("int CloseHandle(void *hObject)"),
        ReadProcessMemory: kernel32.func(
            "int ReadProcessMemory(void *hProcess, void *lpBaseAddress, _Out_ void *lpBuffer, size_t nSize, _Out_ size_t *lpNumberOfBytesRead)"
        ),
        WriteProcessMemory: kernel32.func(
            "int WriteProcessMemory(void *hProcess, void *lpBaseAddress, void *lpBuffer, size_t nSize, _Out_ size_t *lpNumberOfBytesWritten)"
        ),
        VirtualQueryEx: kernel32.func(
            "size_t VirtualQueryEx(void *hProcess, void *lpAddress, _Out_ MEMORY_BASIC_INFORMATION *lpBuffer, size_t dwLength)"
        ),
        EnumProcesses: psapi.func(
            "int EnumProcesses(_Out_ uint32 *lpidProcess, uint32 cb, _Out_ uint32 *lpcbNeeded)"
        ),
        GetModuleFileNameExW: psapi.func(
            "uint32 GetModuleFileNameExW(void *hProcess, void *hModule, _Out_ str16 lpFilename, uint32 nSize)"
        ),
        IsUserAnAdmin: shell32.func("int IsUserAnAdmin()"),
        MBI_SIZE: koffi.sizeof(MEMORY_BASIC_INFORMATION),
    };

    return native;
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function isElevated() {
    try {
        return loadNative().IsUserAnAdmin() !== 0;
    } catch {
        return false;
    }
}

function isSupported() {
    return process.platform === "win32";
}

/* ------------------------------------------------------------------ values */

function encodeValue(type, value) {
    const buf = Buffer.alloc(TYPE_SIZE[type]);
    switch (type) {
        case "int32":
            buf.writeInt32LE(toInt32(value), 0);
            break;
        case "int64":
            buf.writeBigInt64LE(BigInt(Math.trunc(Number(value))), 0);
            break;
        case "float":
            buf.writeFloatLE(Number(value), 0);
            break;
        case "double":
            buf.writeDoubleLE(Number(value), 0);
            break;
        default:
            throw new Error(`Unsupported value type: ${type}`);
    }
    return buf;
}

function decodeValue(type, buf) {
    switch (type) {
        case "int32":
            return buf.readInt32LE(0);
        case "int64":
            return Number(buf.readBigInt64LE(0));
        case "float":
            return buf.readFloatLE(0);
        case "double":
            return buf.readDoubleLE(0);
        default:
            throw new Error(`Unsupported value type: ${type}`);
    }
}

/** Wraps a signed 32-bit integer the way a C cast would. */
function toInt32(value) {
    const n = Math.trunc(Number(value));
    return ((n & 0xffffffff) << 0) | 0;
}

/* --------------------------------------------------------------- processes */

/** Returns every running process we can see, with name and addressability. */
function listProcesses() {
    const api = loadNative();
    const MAX_PIDS = 4096;
    const pids = new Array(MAX_PIDS).fill(0);
    const needed = [0];

    if (!api.EnumProcesses(pids, MAX_PIDS * 4, needed)) {
        throw new Error("EnumProcesses failed");
    }

    const count = Math.min(needed[0] / 4, MAX_PIDS);
    const out = [];

    for (let i = 0; i < count; i++) {
        const pid = pids[i];
        if (!pid) continue;

        // A limited-rights handle is enough to read the executable path.
        const handle = api.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
        let path = "";
        if (handle) {
            const buf = Buffer.alloc(512 * 2);
            if (api.GetModuleFileNameExW(handle, null, buf, 512)) {
                path = buf.toString("utf16le").replace(/\0.*$/, "");
            }
            api.CloseHandle(handle);
        }

        const full = api.OpenProcess(
            PROCESS_QUERY_INFORMATION | PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION,
            0,
            pid
        );
        const readable = !!full;
        if (full) api.CloseHandle(full);

        out.push({
            pid,
            name: path ? path.split(/[\\/]/).pop() : `pid_${pid}`,
            path,
            scannable: readable,
        });
    }

    out.sort((a, b) => a.name.localeCompare(b.name) || a.pid - b.pid);
    return out;
}

/** Opens a handle for scanning/writing. Falls back to read-only access. */
function openProcess(pid) {
    const api = loadNative();
    const id = Number(pid);

    const writable = api.OpenProcess(
        PROCESS_QUERY_INFORMATION | PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION,
        0,
        id
    );
    if (writable) {
        return { handle: writable, writable: true };
    }

    const readOnly = api.OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, 0, id);
    if (readOnly) {
        return { handle: readOnly, writable: false };
    }

    return null;
}

function closeProcess(handle) {
    if (!handle) return;
    try {
        loadNative().CloseHandle(handle);
    } catch {
        /* already gone */
    }
}

/* ---------------------------------------------------------------- scanning */

function isScannable(mbi, writableOnly) {
    if (mbi.State !== MEM_COMMIT) return false;
    if (mbi.Protect & PAGE_GUARD) return false;
    const protect = mbi.Protect & 0xff;
    return (writableOnly ? WRITABLE_PROTECTIONS : READABLE_PROTECTIONS).includes(protect);
}

/**
 * Reads `length` bytes at `address`. Unreadable pages inside the range are
 * retried piecewise; the returned `holes` list marks the byte ranges we could
 * not read so matches inside them can be discarded.
 */
function readChunk(api, handle, address, length) {
    const buf = Buffer.allocUnsafe(length);
    if (api.ReadProcessMemory(handle, address, buf, length, null)) {
        return { buf, holes: null };
    }
    if (length <= FALLBACK_PIECE) return { buf: null, holes: null };

    const out = Buffer.alloc(length);
    const holes = [];
    let anyRead = false;

    for (let off = 0; off < length; off += FALLBACK_PIECE) {
        const len = Math.min(FALLBACK_PIECE, length - off);
        const piece = Buffer.allocUnsafe(len);
        if (api.ReadProcessMemory(handle, address + off, piece, len, null)) {
            piece.copy(out, off);
            anyRead = true;
        } else {
            holes.push([off, off + len]);
        }
    }

    return anyRead ? { buf: out, holes: holes.length ? holes : null } : { buf: null, holes: null };
}

function inHoles(holes, offset) {
    if (!holes) return false;
    for (const [start, end] of holes) {
        if (offset >= start && offset < end) return true;
    }
    return false;
}

/**
 * Finds every occurrence of `needle` fully contained in `buf`. Full
 * containment (rather than "fits so far") is what keeps overlapping chunk
 * boundaries from producing duplicate hits.
 */
function searchChunk(buf, needle, matchedValue, base, length, holes, results, maxResults) {
    const size = needle.length;
    const lastByte = length - size;
    let from = 0;

    for (;;) {
        const at = buf.indexOf(needle, from, lastByte + 1);
        if (at === -1) return;
        if (!inHoles(holes, at)) {
            results.push({ address: base + at, value: matchedValue, previous: null });
            if (results.length >= maxResults) return;
        }
        from = at + 1;
    }
}

async function firstScan(session, options, onProgress) {
    const api = loadNative();
    const { type, value, writableOnly = true, maxResults = 5000 } = options;
    const size = TYPE_SIZE[type];
    const needle = encodeValue(type, value);
    const matchedValue = decodeValue(type, needle);
    const results = [];
    const maxAddress = process.arch === "x64" || process.arch === "arm64" ? MAX_ADDRESS_64 : MAX_ADDRESS_32;

    let address = 0x10000; // skip the null page
    let bytesScanned = 0;
    let regions = 0;
    let sinceYield = 0;
    let truncated = false;
    const startedAt = Date.now();

    while (address < maxAddress) {
        const mbi = {};
        const ret = api.VirtualQueryEx(session.handle, address, mbi, api.MBI_SIZE);
        if (ret !== api.MBI_SIZE) break;

        const base = Number(mbi.BaseAddress);
        const regionSize = Number(mbi.RegionSize);
        if (!(regionSize > 0)) break;

        if (isScannable(mbi, writableOnly)) {
            regions++;
            let offset = 0;
            while (offset < regionSize) {
                const length = Math.min(CHUNK_SIZE, regionSize - offset);
                const { buf, holes } = readChunk(api, session.handle, base + offset, length);
                if (buf) {
                    searchChunk(buf, needle, matchedValue, base + offset, length, holes, results, maxResults);
                    if (results.length >= maxResults) {
                        truncated = true;
                        break;
                    }
                }
                bytesScanned += length;
                offset += length > size ? length - (size - 1) : length;
                if (++sinceYield >= 4) {
                    sinceYield = 0;
                    onProgress?.({ bytesScanned, found: results.length, elapsedMs: Date.now() - startedAt });
                    await tick();
                }
            }
            if (truncated) break;
        }

        address = base + regionSize;
    }

    session.results = results;
    session.type = type;
    session.truncated = truncated;

    return {
        count: results.length,
        truncated,
        regions,
        bytesScanned,
        elapsedMs: Date.now() - startedAt,
    };
}

const NEXT_SCAN_MODES = ["exact", "changed", "unchanged", "increased", "decreased"];

/** Re-reads every known address and keeps the ones matching the filter. */
function nextScan(session, options) {
    const api = loadNative();
    const { type, mode = "exact", value } = options;

    if (!NEXT_SCAN_MODES.includes(mode)) throw new Error(`Unknown next-scan mode: ${mode}`);
    if (!session.results.length) {
        return { count: 0, previousCount: 0, elapsedMs: 0 };
    }

    const startedAt = Date.now();
    const size = TYPE_SIZE[type];
    const needle = mode === "exact" ? encodeValue(type, value) : null;
    const buf = Buffer.allocUnsafe(size);
    const kept = [];

    for (const row of session.results) {
        if (!api.ReadProcessMemory(session.handle, row.address, buf, size, null)) continue;

        const current = decodeValue(type, buf);
        let keep;
        if (mode === "exact") {
            keep = buf.equals(needle);
        } else if (mode === "changed") {
            keep = current !== row.value;
        } else if (mode === "unchanged") {
            keep = current === row.value;
        } else if (mode === "increased") {
            keep = current > row.value;
        } else {
            keep = current < row.value;
        }

        if (keep) kept.push({ address: row.address, value: current, previous: row.value });
    }

    const previousCount = session.results.length;
    session.results = kept;
    session.type = type;

    return { count: kept.length, previousCount, elapsedMs: Date.now() - startedAt };
}

/** Re-reads the stored addresses so the table can show live values. */
function refreshResults(session) {
    const api = loadNative();
    const type = session.type;
    if (!type) return;
    const size = TYPE_SIZE[type];
    const buf = Buffer.allocUnsafe(size);

    for (const row of session.results) {
        if (api.ReadProcessMemory(session.handle, row.address, buf, size, null)) {
            row.value = decodeValue(type, buf);
        } else {
            row.value = null;
        }
    }
}

function writeValue(session, address, type, value) {
    if (!session.writable) {
        return { ok: false, error: "Attached with read-only access. Restart as Administrator." };
    }
    const api = loadNative();
    const buf = encodeValue(type, value);
    const written = [0];
    const ok = api.WriteProcessMemory(session.handle, Number(address), buf, buf.length, written);
    if (!ok) {
        return { ok: false, error: "WriteProcessMemory failed (address may no longer be valid)." };
    }
    return { ok: true, bytesWritten: written[0] };
}

/** Reads one address, used to confirm a write. */
function readValue(session, address, type) {
    const api = loadNative();
    const size = TYPE_SIZE[type];
    const buf = Buffer.allocUnsafe(size);
    if (!api.ReadProcessMemory(session.handle, Number(address), buf, size, null)) return null;
    return decodeValue(type, buf);
}

/* ----------------------------------------------------------------- session */

const sessions = new Map();

function attach(pid) {
    const id = Number(pid);
    const existing = sessions.get(id);
    if (existing) return describe(existing);

    const opened = openProcess(id);
    if (!opened) {
        return {
            ok: false,
            error:
                "Could not open this process. Try running the app as Administrator (protected/system processes cannot be opened).",
        };
    }

    const name = listProcesses().find((p) => p.pid === id)?.name || `pid_${id}`;
    const session = {
        pid: id,
        name,
        handle: opened.handle,
        writable: opened.writable,
        type: null,
        results: [],
        truncated: false,
    };
    sessions.set(id, session);
    return describe(session);
}

function describe(session) {
    return {
        ok: true,
        pid: session.pid,
        name: session.name,
        writable: session.writable,
        type: session.type,
        count: session.results.length,
        truncated: session.truncated,
    };
}

function getSession(pid) {
    const session = pid == null ? null : sessions.get(Number(pid));
    if (!session) throw new Error("No process attached.");
    return session;
}

function detach(pid) {
    const session = pid == null ? null : sessions.get(Number(pid));
    if (!session) return { ok: true };
    closeProcess(session.handle);
    sessions.delete(Number(pid));
    return { ok: true };
}

function detachAll() {
    for (const session of sessions.values()) closeProcess(session.handle);
    sessions.clear();
}

module.exports = {
    TYPE_SIZE,
    isSupported,
    isElevated,
    listProcesses,
    attach,
    detach,
    detachAll,
    getSession,
    firstScan,
    nextScan,
    refreshResults,
    readValue,
    writeValue,
};
