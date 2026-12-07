import { Crosshair, Radar } from "lucide-react";
import { SCAN_MODES, VALUE_TYPES, formatBytes, formatDuration } from "../lib/values.js";

const inputClass =
    "w-full rounded border border-white/10 bg-[#0b1017] px-2 py-1.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500/60 focus:outline-none disabled:opacity-50";
const labelClass = "mb-1 block text-[11px] font-medium tracking-wide text-slate-400 uppercase";

function ScanPanel({
    attached,
    valueType,
    onValueTypeChange,
    scanValue,
    onScanValueChange,
    nextValue,
    onNextValueChange,
    nextMode,
    onNextModeChange,
    writableOnly,
    onWritableOnlyChange,
    onFirstScan,
    onNextScan,
    scanning,
    progress,
    hasResults,
}) {
    const attachedSession = attached?.ok ? attached : null;
    const mode = SCAN_MODES.find((m) => m.id === nextMode) ?? SCAN_MODES[0];

    return (
        <section className="border-b border-white/10 bg-[#0f1620] px-4 py-3">
            {!attachedSession ? (
                <p className="text-sm text-slate-500">
                    Select a process on the left to start scanning its memory.
                </p>
            ) : (
                <>
                    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-sm text-slate-400">Attached to</span>
                        <span className="font-medium text-sky-300">{attachedSession.name}</span>
                        <span className="font-mono text-xs text-slate-500">PID {attachedSession.pid}</span>
                        {!attachedSession.writable && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                                read-only access
                            </span>
                        )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        <div>
                            <label className={labelClass} htmlFor="value-type">
                                Value type
                            </label>
                            <select
                                id="value-type"
                                value={valueType}
                                onChange={(event) => onValueTypeChange(event.target.value)}
                                disabled={scanning}
                                className={inputClass}
                            >
                                {VALUE_TYPES.map((type) => (
                                    <option key={type.id} value={type.id}>
                                        {type.label}
                                    </option>
                                ))}
                            </select>

                            <label className={`${labelClass} mt-3`} htmlFor="scan-value">
                                Value to find
                            </label>
                            <input
                                id="scan-value"
                                value={scanValue}
                                onChange={(event) => onScanValueChange(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") onFirstScan();
                                }}
                                placeholder="e.g. 100, 0x64 or 12.5"
                                spellCheck={false}
                                disabled={scanning}
                                className={inputClass}
                            />

                            <div className="mt-3 flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={onFirstScan}
                                    disabled={scanning || !scanValue.trim()}
                                    className="flex items-center gap-2 rounded bg-sky-600 px-3 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-40"
                                >
                                    <Radar className="h-4 w-4" />
                                    First scan
                                </button>
                                <label className="flex items-center gap-2 text-xs text-slate-400">
                                    <input
                                        type="checkbox"
                                        checked={writableOnly}
                                        onChange={(event) => onWritableOnlyChange(event.target.checked)}
                                        disabled={scanning}
                                        className="h-3.5 w-3.5 accent-sky-500"
                                    />
                                    Writable memory only
                                </label>
                            </div>
                        </div>

                        <div>
                            <label className={labelClass} htmlFor="scan-mode">
                                Next scan filter
                            </label>
                            <select
                                id="scan-mode"
                                value={nextMode}
                                onChange={(event) => onNextModeChange(event.target.value)}
                                disabled={scanning}
                                className={inputClass}
                            >
                                {SCAN_MODES.map((option) => (
                                    <option key={option.id} value={option.id}>
                                        {option.label}
                                    </option>
                                ))}
                            </select>

                            <label className={`${labelClass} mt-3`} htmlFor="next-value">
                                Value
                            </label>
                            <input
                                id="next-value"
                                value={nextValue}
                                onChange={(event) => onNextValueChange(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") onNextScan();
                                }}
                                placeholder={mode.needsValue ? "e.g. 250" : "not needed for this filter"}
                                spellCheck={false}
                                disabled={scanning || !mode.needsValue}
                                className={inputClass}
                            />

                            <button
                                type="button"
                                onClick={onNextScan}
                                disabled={scanning || !hasResults || (mode.needsValue && !nextValue.trim())}
                                className="mt-3 flex items-center gap-2 rounded border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-sm font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                            >
                                <Crosshair className="h-4 w-4" />
                                Next scan
                            </button>
                        </div>
                    </div>

                    <div className="mt-3 h-5">
                        {scanning ? (
                            <div className="flex items-center gap-3 text-xs text-slate-400">
                                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-white/10">
                                    <div className="h-full w-1/3 animate-pulse rounded-full bg-sky-500" />
                                </div>
                                <span>
                                    scanning {formatBytes(progress?.bytesScanned)} · {progress?.found ?? 0} matches
                                </span>
                            </div>
                        ) : (
                            progress?.elapsedMs !== undefined && (
                                <span className="text-xs text-slate-500">
                                    Last scan: {formatBytes(progress.bytesScanned)} in{" "}
                                    {formatDuration(progress.elapsedMs)}
                                </span>
                            )
                        )}
                    </div>
                </>
            )}
        </section>
    );
}

export default ScanPanel;
