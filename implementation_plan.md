# Implementation Plan: Simple Memory Scanner with Process Selection & Memory Editing

Create an interactive Memory Scanner application in Electron (React + Tailwind CSS) capable of listing Windows processes, scanning process virtual memory (First Scan & Next Scan), displaying found addresses with live values, and editing memory values (Cheat Engine style).

## User Review Required

> [!IMPORTANT]
> **Windows Native Memory Access**: To scan and write memory in external Windows processes, the scanner uses Win32 APIs (`OpenProcess`, `VirtualQueryEx`, `ReadProcessMemory`, `WriteProcessMemory`). On Windows, scanning certain protected or elevated processes may require running Electron as Administrator. A built-in "Launch Test Target" is also provided so you can instantly test scanning and editing without needing elevated permissions or external games.

## Architecture & Design

```
+-------------------------------------------------------------+
|                 Electron React Frontend                     |
|  - Process Picker Modal (Search, Refresh, Select Process)   |
|  - Scanner Controls (Value Type, Scan Type, New/Next Scan)  |
|  - Memory Address Table (Hex Address, Value, Previous)      |
|  - Value Editor Modal / Inline Edit                         |
|  - Built-in Dummy Test Target for Instant Demo              |
+------------------------------+------------------------------+
                               | IPC (window.scannerApi)
+------------------------------v------------------------------+
|                 Electron Main Process                       |
|  - Manages scanner-helper child process & IPC               |
|  - Spawns & communicates via JSON-RPC / CLI                 |
+------------------------------+------------------------------+
                               | Stdin / Stdout (JSON)
+------------------------------v------------------------------+
|              C# Memory Scanner Helper (.exe)                |
|  - Compiled with native csc.exe (x64)                       |
|  - OpenProcess / VirtualQueryEx / ReadProcessMemory         |
|  - WriteProcessMemory for direct memory editing             |
|  - Ultra-fast chunked memory scanning                       |
+-------------------------------------------------------------+
```

## Proposed Changes

### Native Scanner Backend

#### [NEW] [scanner_helper.cs](file:///d:/projects/electron/forge/native/scanner_helper.cs)
- Implement a 64-bit C# command-line and daemon tool:
  - `list-processes`: Enumerate all running processes with PID, Name, Window Title, and Architecture.
  - `new-scan`: Query readable/writable committed memory pages via `VirtualQueryEx`, scan for target values (supporting Int8, Int16, Int32, Int64, Float, Double, String), cache match addresses.
  - `next-scan`: Re-read cached match addresses using `ReadProcessMemory` and filter by Exact Value, Increased, Decreased, Changed, or Unchanged.
  - `write-memory`: Write new values into specified address using `WriteProcessMemory`.
  - `read-addresses`: Bulk read current values for displayed addresses to support live updating.
- Compile script or npm build step to build `native/scanner_helper.exe` using `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`.

---

### Electron Backend & IPC

#### [MODIFY] [main.cjs](file:///d:/projects/electron/forge/main.cjs)
- Register IPC handlers:
  - `scanner:list-processes`: returns process list.
  - `scanner:new-scan`: triggers new scan on selected PID.
  - `scanner:next-scan`: runs next scan on previous results.
  - `scanner:write-memory`: writes value to address.
  - `scanner:read-addresses`: live refresh values.
  - `scanner:start-demo-target`: launch an internal dummy target process with editable integer variables (Health, Gold, Ammo) for easy testing.
- Ensure proper window size (1024x720) and clean Electron window styling.

#### [MODIFY] [preload.js](file:///d:/projects/electron/forge/preload.js)
- Expose secure, typed `window.scannerApi` via `contextBridge.exposeInMainWorld`.

---

### React Frontend UI

#### [NEW] [src/components/ProcessModal.jsx](file:///d:/projects/electron/forge/src/components/ProcessModal.jsx)
- Modal window for selecting a process:
  - Search filter (by process name or PID)
  - Toggle between "Windowed Applications" and "All Processes"
  - Process details (PID, Process Name, Window Title)
  - "Attach" button

#### [NEW] [src/components/MemoryTable.jsx](file:///d:/projects/electron/forge/src/components/MemoryTable.jsx)
- Results table showing:
  - Hex Address (e.g., `0x00007FF712345678`)
  - Current Value
  - Previous Value
  - Value Type
- Interactive Features:
  - Double-click or click "Edit" to open inline / modal value editor
  - Copy address to clipboard
  - Add to Saved Addresses watchlist

#### [NEW] [src/components/EditValueModal.jsx](file:///d:/projects/electron/forge/src/components/EditValueModal.jsx)
- Modal to input new value with validation based on data type, submitting `writeProcessMemory` and updating the UI immediately.

#### [NEW] [src/components/DemoTargetModal.jsx](file:///d:/projects/electron/forge/src/components/DemoTargetModal.jsx)
- A convenient interactive test target that runs in a small window or panel: displays "Score: 100", "Coins: 50", with "+10 Score", "-5 Score" buttons. Users can attach to this demo process, scan for "100", change score to "110", next-scan for "110", find the address, and edit it to "999999"!

#### [MODIFY] [src/App.jsx](file:///d:/projects/electron/forge/src/App.jsx)
- Full-featured, modern dark-themed memory scanner interface:
  - Header: Selected process banner, "Select Process" button, "Launch Demo Target" button.
  - Control Panel: Scan Value input, Data Type selector (4 Bytes / 2 Bytes / 1 Byte / 8 Bytes / Float), Scan Type selector (Exact Value, Increased, Decreased, Changed, Unchanged).
  - Action Buttons: "New Scan" (primary), "Next Scan" (active after first scan), "Reset Scan".
  - Status Bar: Addresses found count, scan duration, memory usage.
  - Split view / tabs for Scan Results and Saved Watchlist.

---

## Verification Plan

### Automated & Build Tests
1. Compile `scanner_helper.cs` to `scanner_helper.exe` using `csc.exe`.
2. Test CLI commands directly (`scanner_helper.exe list-processes`, `scanner_helper.exe scan ...`).
3. Run `npm run react:lint` and `npm run react:build` to verify zero build or lint errors.

### Manual Verification
1. Launch Electron with `npm run dev`.
2. Open Process Selection window, verify processes are enumerated with PID, name, and window title.
3. Launch Demo Target (or pick a known process like Notepad / Demo Target).
4. Perform "New Scan" with initial value (e.g. 100). Verify addresses are listed.
5. Change value in demo target, perform "Next Scan" with new value. Verify list narrows down to exact address.
6. Edit value from scanner to new number (e.g., 99999).
7. Verify the target process memory is modified and reflects the new value.
