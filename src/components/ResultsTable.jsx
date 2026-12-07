import { useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { formatAddress, formatValue } from "../lib/values.js";

/** One result row: shows the address, live value and lets the value be edited. */
function ResultRow({ row, type, writable, onWrite }) {
    const [draft, setDraft] = useState(null);
    const [status, setStatus] = useState(null); // "saving" | "saved" | error text
    const value = formatValue(row.value, type);

    const commit = async () => {
        const next = draft;
        setDraft(null);
        if (next === null || next.trim() === value.trim()) return;
        setStatus("saving");
        const result = await onWrite(row.address, next);
        setStatus(result.ok ? "saved" : result.error || "failed");
        setTimeout(() => setStatus(null), 2500);
    };

    const changed = row.previous !== null && row.previous !== undefined && row.previous !== row.value;

    return (
        <tr className="border-b border-white/5 hover:bg-white/5">
            <td className="px-2 py-1 text-right font-mono text-xs text-slate-500">{row.index}</td>
            <td className="px-2 py-1 font-mono text-xs text-sky-300">{formatAddress(row.address)}</td>
            <td className="px-2 py-1 font-mono text-sm text-slate-100">{value}</td>
            <td className={`px-2 py-1 font-mono text-xs ${changed ? "text-amber-300" : "text-slate-600"}`}>
                {row.previous === null || row.previous === undefined ? "—" : formatValue(row.previous, type)}
            </td>
            <td className="px-2 py-1">
                <input
                    value={draft ?? value}
                    onChange={(event) => setDraft(event.target.value)}
                    onFocus={() => setDraft((current) => current ?? value)}
                    onBlur={commit}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                        if (event.key === "Escape") {
                            setDraft(null);
                            event.currentTarget.blur();
                        }
                    }}
                    disabled={!writable}
                    spellCheck={false}
                    title={writable ? "Type a new value and press Enter to write it" : "Read-only access"}
                    className="w-28 rounded border border-white/10 bg-[#0b1017] px-2 py-0.5 font-mono text-xs text-slate-200 focus:border-sky-500/60 focus:outline-none disabled:opacity-40"
                />
                {status && (
                    <span
                        className={`ml-2 text-[11px] ${
                            status === "saved" ? "text-emerald-400" : status === "saving" ? "text-slate-400" : "text-red-400"
                        }`}
                    >
                        {status === "saving" ? "…" : status === "saved" ? "written" : status}
                    </span>
                )}
            </td>
        </tr>
    );
}

function ResultsTable({
    rows,
    total,
    offset,
    pageSize,
    onPageChange,
    onRefresh,
    onWrite,
    type,
    writable,
    truncated,
    busy,
}) {
    const page = Math.floor(offset / pageSize);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const first = total === 0 ? 0 : offset + 1;
    const last = Math.min(offset + rows.length, total);

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2">
                <div className="flex items-center gap-3">
                    <h2 className="text-sm font-semibold text-slate-100">Results</h2>
                    <span className="text-xs text-slate-400">
                        {total === 0 ? "none" : `${first}–${last} of ${total}`}
                    </span>
                    {truncated && (
                        <span
                            className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300"
                            title="The scan stopped at the result limit. Narrow it down with a next scan."
                        >
                            result limit reached
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => onRefresh()}
                        disabled={busy || total === 0}
                        className="flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-xs text-slate-300 hover:bg-white/10 disabled:opacity-40"
                    >
                        <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                        Reread values
                    </button>
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => onPageChange(page - 1)}
                            disabled={busy || page <= 0}
                            className="rounded border border-white/10 p-1 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <span className="px-1 text-xs text-slate-400">
                            {page + 1}/{pageCount}
                        </span>
                        <button
                            type="button"
                            onClick={() => onPageChange(page + 1)}
                            disabled={busy || page >= pageCount - 1}
                            className="rounded border border-white/10 p-1 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                        >
                            <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-left">
                    <thead className="sticky top-0 bg-[#0f1620] text-[11px] tracking-wide text-slate-400 uppercase">
                        <tr>
                            <th className="w-16 px-2 py-2 text-right font-medium">#</th>
                            <th className="px-2 py-2 font-medium">Address</th>
                            <th className="px-2 py-2 font-medium">Value</th>
                            <th className="px-2 py-2 font-medium">Previous</th>
                            <th className="px-2 py-2 font-medium">New value</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <ResultRow
                                key={row.address}
                                row={row}
                                type={type}
                                writable={writable}
                                onWrite={onWrite}
                            />
                        ))}
                    </tbody>
                </table>
                {rows.length === 0 && (
                    <p className="px-4 py-6 text-sm text-slate-500">
                        No values yet. Pick a process, then run a first scan.
                    </p>
                )}
            </div>
        </div>
    );
}

export default ResultsTable;
