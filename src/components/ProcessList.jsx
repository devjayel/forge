import { Lock, RefreshCw, Search } from "lucide-react";

function ProcessList({
    processes,
    filter,
    onFilterChange,
    selectedPid,
    onSelect,
    loading,
    error,
    onRefresh,
}) {
    const visible = processes.filter((p) => {
        const needle = filter.trim().toLowerCase();
        if (!needle) return true;
        return p.name.toLowerCase().includes(needle) || String(p.pid).includes(needle);
    });

    return (
        <aside className="flex w-80 shrink-0 flex-col border-r border-white/10 bg-[#0d141d]">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <div className="flex items-baseline gap-2">
                    <h2 className="text-sm font-semibold text-slate-100">Processes</h2>
                    <span className="text-xs text-slate-500">{processes.length}</span>
                </div>
                <button
                    type="button"
                    onClick={onRefresh}
                    disabled={loading}
                    title="Refresh process list"
                    className="flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-xs text-slate-300 hover:bg-white/10 disabled:opacity-50"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                    Refresh
                </button>
            </div>

            <div className="relative border-b border-white/10 px-3 py-2">
                <Search className="pointer-events-none absolute top-1/2 left-5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                    value={filter}
                    onChange={(event) => onFilterChange(event.target.value)}
                    placeholder="Filter by name or PID"
                    spellCheck={false}
                    className="w-full rounded border border-white/10 bg-[#0b1017] py-1.5 pr-2 pl-7 text-sm text-slate-200 placeholder:text-slate-600 focus:border-sky-500/60 focus:outline-none"
                />
            </div>

            {error && (
                <p className="border-b border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                    {error}
                </p>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
                {visible.length === 0 && (
                    <p className="px-3 py-4 text-xs text-slate-500">
                        {processes.length === 0 ? "No processes found." : "Nothing matches that filter."}
                    </p>
                )}
                {visible.map((process) => {
                    const selected = process.pid === selectedPid;
                    return (
                        <button
                            key={process.pid}
                            type="button"
                            onClick={() => onSelect(process.pid)}
                            title={process.path || process.name}
                            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${
                                selected
                                    ? "bg-sky-500/20 text-sky-100"
                                    : "text-slate-300 hover:bg-white/5"
                            }`}
                        >
                            <span className="min-w-0 flex-1 truncate">{process.name}</span>
                            {!process.scannable && (
                                <span
                                    className="shrink-0"
                                    title="Cannot open for reading — try running as Administrator"
                                >
                                    <Lock className="h-3.5 w-3.5 text-amber-400/80" />
                                </span>
                            )}
                            <span className="shrink-0 font-mono text-xs text-slate-500">{process.pid}</span>
                        </button>
                    );
                })}
            </div>
        </aside>
    );
}

export default ProcessList;
