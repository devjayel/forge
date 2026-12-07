# Forge Scanner

A Cheat-Engine-style memory scanner for Windows, built on the
[Electron + React + Vite + Tailwind](https://github.com/devjayel/electron-vite-react-tailwind) starter.

It lists running processes, attaches to one, scans its memory for a value, narrows the
results with follow-up scans, and lets you edit the values it finds — directly in the process.

## Tech Stack

| Technology | Version | Description |
|---|---|---|
| [Electron](https://www.electronjs.org/) | ^44.4.3 | Desktop app shell, hosts the scanner engine |
| [koffi](https://koffi.dev/) | ^3.3.1 | FFI into `kernel32`/`psapi` — no native build step |
| [React](https://react.dev/) | ^19.3.0 | UI |
| [Vite](https://vite.dev/) | ^8.3.0 | Build tool and dev server |
| [Tailwind CSS](https://tailwindcss.com/) | ^4.3.3 | Styling |
| [ESLint](https://eslint.org/) | ^9.39.5 | Linting |
| [Electron Builder](https://www.electron.build/) | ^26.15.3 | Packaging |

## Requirements

- Windows (scanning uses `ReadProcessMemory`/`WriteProcessMemory`; elsewhere the app shows a notice)
- Node.js 18+
- **Administrator rights** to read most processes. Without them, elevated and protected
  processes refuse to open — the app shows a banner with a one-click **Restart as
  Administrator** button.

## Installation

```bash
npm i
```

## Usage

**Development** — start Vite and Electron together:

```bash
npm run dev
```

**Build** — bundle and package the app:

```bash
npm run electron:build
```

## Scanning workflow

1. **Pick a process** in the left sidebar (filter by name or PID). A padlock marks processes
   that cannot be opened without elevation.
2. **Choose the value type** — 4-byte int, 8-byte int, float or double.
3. **Enter a value** and press **First scan**. `100`, `0x64` and `12.5` are all accepted.
4. **Change the value in the target program**, then narrow the list with **Next scan**:
   *Exact value*, *Changed value*, *Unchanged value*, *Increased value* or *Decreased value*.
5. **Edit any result** by typing a new value into that row's field and pressing Enter. The
   write is confirmed by reading the address back, and the scan log records it.

Results live in the main process; the table pages through them, and **Reread values**
refreshes the visible rows from live memory.

### Scan details

- Only committed, readable memory is searched — by default only writable regions
  (`PAGE_READWRITE`, `PAGE_WRITECOPY`, `PAGE_EXECUTE_READWRITE`, `PAGE_EXECUTE_WRITECOPY`);
  widen it with the *Writable memory only* checkbox.
- Memory is read in 1 MB chunks with a small overlap, so values spanning a chunk boundary
  are still matched. Unreadable pages inside a chunk are skipped and excluded from results.
- Progress streams to the UI and the scan yields between chunks, so the window stays responsive.
- Scans stop at 5,000 results and flag *result limit reached* — narrow the search with a next
  scan to keep going.
- Without elevation, attaching still works for same-user processes; if only read access is
  available, editing is disabled and the row inputs are greyed out.

### Known limitations

- No pointer scans, string/text scans or cheat tables.
- 8-byte integers are handled as JavaScript numbers, so values above 2^53 lose precision.
- Results are addresses, not values: if the target program moves or frees them, next scans
  drop the stale entries.
- A process handle stays open while attached; use **Detach** (or quit) to release it.

## Scripts

| Script | Description |
|---|---|
| `npm run dev` | Start the Vite dev server and launch Electron concurrently |
| `npm run react:dev` | Start the Vite dev server |
| `npm run react:build` | Build the React app for production |
| `npm run react:lint` | Lint source files with ESLint |
| `npm run react:preview` | Preview the production build locally |
| `npm run electron:dev` | Launch Electron in dev mode |
| `npm run electron:build` | Build the React app and package with Electron Builder |

## Project layout

| Path | Purpose |
|---|---|
| `main.cjs` | Electron main process: window, IPC handlers, request validation, elevation helper |
| `scanner.cjs` | Scanner engine: process enumeration, memory region walk, scan/filter, read and write |
| `preload.js` | Exposes the `window.scanner` API to the renderer through `contextBridge` |
| `src/App.jsx` | App shell: state, IPC calls and layout |
| `src/components/` | `ProcessList`, `ScanPanel` and the editable `ResultsTable` |
| `src/lib/values.js` | Value types, scan modes, formatting and parsing helpers |
