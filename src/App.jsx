import { useCallback, useEffect, useState } from "react";
import { ScanLine, ShieldAlert } from "lucide-react";
import ProcessList from "./components/ProcessList.jsx";
import ScanPanel from "./components/ScanPanel.jsx";
import ResultsTable from "./components/ResultsTable.jsx";
import { PAGE_SIZE, formatDuration } from "./lib/values.js";

const api = window.scanner;

const EMPTY_RESULTS = { rows: [], total: 0, offset: 0, truncated: false, type: null, writable: false };

function App() {
    const [env, setEnv] = useState(null);
    const [processes, setProcesses] = useState([]);
    const [processError, setProcessError] = useState(null);
    const [processLoading, setProcessLoading] = useState(false);
    const [filter, setFilter] = useState("");

    const [attached, setAttached] = useState(null);
    const [valueType, setValueType] = useState("int32");
    const [scanValue, setScanValue] = useState("");
    const [nextValue, setNextValue] = useState("");
    const [nextMode, setNextMode] = useState("exact");
    const [writableOnly, setWritableOnly] = useState(true);

    const [scanning, setScanning] = useState(false);
    const [progress, setProgress] = useState(null);
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState(EMPTY_RESULTS);
    const [notice, setNotice] = useState(null);
    const [log, setLog] = useState([]);

    const activePid = attached?.ok ? attached.pid : null;
    const displayType = results.type ?? valueType;

    const addLog = useCallback((text, tone = "info") => {
        setLog((entries) => [{ id: `${Date.now()}-${Math.random()}`, text, tone }, ...entries].slice(0, 50));
    }, []);

    const refreshProcesses = useCallback(async () => {
        setProcessLoading(true);
        setProcessError(null);
        const response = await api.listProcesses();
        setProcessLoading(false);
        if (response.ok) {
            setProcesses(response.processes);
        } else {
            setProcessError(response.error);
        }
    }, []);

    const loadResults = useCallback(async (pid, offset, refresh) => {
        const response = await api.results({ pid, offset, limit: PAGE_SIZE, refresh });
        if (!response.ok) {
            setNotice(response.error);
            return;
        }
        setResults({
            rows: response.rows,
            total: response.total,
            offset: response.offset,
            truncated: response.truncated,
            type: response.type,
            writable: response.writable,
        });
    }, []);

    // Load the environment and process list once, and stream scan progress in.
    useEffect(() => {
        let cancelled = false;

        (async () => {
            const [environment, response] = await Promise.all([api.env(), api.listProcesses()]);
            if (cancelled) return;
            setEnv(environment);
            if (response.ok) {
                setProcesses(response.processes);
            } else {
                setProcessError(response.error);
            }
        })();

        const unsubscribe = api.onProgress(setProgress);
        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, []);

    const handleSelect = useCallback(
        async (pid) => {
            const response = await api.attach(pid);
            if (!response.ok) {
                setNotice(response.error);
                return;
            }
            setAttached(response);
            setResults(EMPTY_RESULTS);
            setProgress(null);
            setNotice(null);
            addLog(`Attached to ${response.name} (PID ${response.pid})`);
        },
        [addLog]
    );

    const handleDetach = useCallback(async () => {
        if (activePid !== null) {
            await api.detach(activePid);
            addLog(`Detached from PID ${activePid}`);
        }
        setAttached(null);
        setResults(EMPTY_RESULTS);
        setProgress(null);
    }, [activePid, addLog]);

    const runFirstScan = useCallback(async () => {
        if (activePid === null) return;
        setScanning(true);
        setNotice(null);
        setProgress({ bytesScanned: 0, found: 0 });

        const response = await api.firstScan({
            pid: activePid,
            type: valueType,
            value: scanValue,
            writableOnly,
        });
        setScanning(false);

        if (!response.ok) {
            setNotice(response.error);
            addLog(`Scan failed: ${response.error}`, "error");
            return;
        }

        setProgress({
            bytesScanned: response.bytesScanned,
            found: response.count,
            elapsedMs: response.elapsedMs,
        });
        addLog(
            `First scan for ${scanValue} (${response.type}) → ${response.count} results in ${formatDuration(
                response.elapsedMs
            )}${response.truncated ? " (result limit reached)" : ""}`
        );
        await loadResults(activePid, 0, false);
    }, [activePid, valueType, scanValue, writableOnly, addLog, loadResults]);

    const runNextScan = useCallback(async () => {
        if (activePid === null) return;
        setScanning(true);
        setNotice(null);

        const response = await api.nextScan({ pid: activePid, mode: nextMode, value: nextValue });
        setScanning(false);

        if (!response.ok) {
            setNotice(response.error);
            addLog(`Next scan failed: ${response.error}`, "error");
            return;
        }

        addLog(
            `Next scan (${nextMode}) narrowed ${response.previousCount} → ${
                response.count
            } results in ${formatDuration(response.elapsedMs)}`
        );
        await loadResults(activePid, 0, false);
    }, [activePid, nextMode, nextValue, addLog, loadResults]);

    const handleWrite = useCallback(
        async (address, rawValue) => {
            const response = await api.write({ pid: activePid, address, value: rawValue });
            if (response.ok) {
                addLog(
                    `Wrote ${response.value} to 0x${Number(address).toString(16).toUpperCase()}`,
                    "success"
                );
                // Reflect the confirmed value without reloading the page.
                setResults((current) => ({
                    ...current,
                    rows: current.rows.map((row) =>
                        row.address === address ? { ...row, value: response.value } : row
                    ),
                }));
            } else {
                setNotice(response.error);
                addLog(`Write failed: ${response.error}`, "error");
            }
            return response;
        },
        [activePid, addLog]
    );

    const handlePageChange = useCallback(
        (page) => {
            if (activePid === null) return;
            setBusy(true);
            loadResults(activePid, Math.max(0, page) * PAGE_SIZE, true).finally(() => setBusy(false));
        },
        [activePid, loadResults]
    );

    const handleReread = useCallback(() => {
        if (activePid === null) return;
        setBusy(true);
        loadResults(activePid, results.offset, true).finally(() => setBusy(false));
    }, [activePid, results.offset, loadResults]);

    if (env && !env.supported) {
        return (
            <div className="flex h-screen items-center justify-center bg-[#0b1017] p-8 text-center text-slate-300">
                <div>
                    <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-amber-400" />
                    <h1 className="text-lg font-semibold">Memory scanning needs Windows</h1>
                    <p className="mt-2 text-sm text-slate-400">
                        The scanner uses ReadProcessMemory / WriteProcessMemory, which only exist on Windows.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex h-screen flex-col overflow-hidden bg-[#0b1017] text-slate-200">
            <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#0f1620] px-4">
                <div className="flex items-center gap-2">
                    <ScanLine className="h-4 w-4 text-sky-400" />
                    <h1 className="text-sm font-semibold text-slate-100">Forge Scanner</h1>
                    <span className="hidden text-xs text-slate-500 sm:inline">process memory scanner</span>
                </div>
                <div className="flex items-center gap-3">
                    {activePid !== null && (
                        <span className="hidden items-center gap-2 text-xs text-slate-400 md:flex">
                            <span className="font-mono">PID {activePid}</span>
                            <span className="text-slate-600">|</span>
                            <span>{attached.writable ? "read/write" : "read only"}</span>
                        </span>
                    )}
                    <button
                        type="button"
                        onClick={handleDetach}
                        disabled={activePid === null}
                        className="rounded border border-white/10 px-2 py-1 text-xs text-slate-300 hover:bg-white/10 disabled:opacity-40"
                    >
                        Detach
                    </button>
                </div>
            </header>

            {env && !env.elevated && (
                <div className="flex shrink-0 items-center gap-3 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span className="flex-1">
                        Running without Administrator rights — protected and elevated processes will refuse to
                        open.
                    </span>
                    <button
                        type="button"
                        onClick={() => api.relaunchElevated()}
                        className="rounded border border-amber-400/40 px-2 py-1 font-medium hover:bg-amber-400/20"
                    >
                        Restart as Administrator
                    </button>
                </div>
            )}

            {notice && (
                <div className="flex shrink-0 items-center gap-3 border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-xs text-red-200">
                    <span className="flex-1">{notice}</span>
                    <button
                        type="button"
                        onClick={() => setNotice(null)}
                        className="rounded border border-red-400/30 px-2 py-0.5 hover:bg-red-400/20"
                    >
                        Dismiss
                    </button>
                </div>
            )}

            <div className="flex min-h-0 flex-1">
                <ProcessList
                    processes={processes}
                    filter={filter}
                    onFilterChange={setFilter}
                    selectedPid={activePid}
                    onSelect={handleSelect}
                    loading={processLoading}
                    error={processError}
                    onRefresh={refreshProcesses}
                />

                <main className="flex min-w-0 flex-1 flex-col">
                    <ScanPanel
                        attached={attached}
                        valueType={valueType}
                        onValueTypeChange={setValueType}
                        scanValue={scanValue}
                        onScanValueChange={setScanValue}
                        nextValue={nextValue}
                        onNextValueChange={setNextValue}
                        nextMode={nextMode}
                        onNextModeChange={setNextMode}
                        writableOnly={writableOnly}
                        onWritableOnlyChange={setWritableOnly}
                        onFirstScan={runFirstScan}
                        onNextScan={runNextScan}
                        scanning={scanning}
                        progress={progress}
                        hasResults={results.total > 0}
                    />

                    <ResultsTable
                        rows={results.rows}
                        total={results.total}
                        offset={results.offset}
                        pageSize={PAGE_SIZE}
                        onPageChange={handlePageChange}
                        onRefresh={handleReread}
                        onWrite={handleWrite}
                        type={displayType}
                        writable={results.writable}
                        truncated={results.truncated}
                        busy={busy}
                    />
                </main>
            </div>

            <footer className="h-28 shrink-0 overflow-y-auto border-t border-white/10 bg-[#0d141d] px-4 py-2 font-mono text-[11px]">
                {log.length === 0 ? (
                    <p className="text-slate-600">Scan log</p>
                ) : (
                    log.map((entry) => (
                        <p
                            key={entry.id}
                            className={
                                entry.tone === "error"
                                    ? "text-red-400"
                                    : entry.tone === "success"
                                      ? "text-emerald-400"
                                      : "text-slate-400"
                            }
                        >
                            {entry.text}
                        </p>
                    ))
                )}
            </footer>
        </div>
    );
}

export default App;
