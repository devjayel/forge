/** Value types the scanner understands, in menu order. */
export const VALUE_TYPES = [
    { id: "int32", label: "4 Bytes (int32)" },
    { id: "int64", label: "8 Bytes (int64)" },
    { id: "float", label: "Float (32-bit)" },
    { id: "double", label: "Double (64-bit)" },
];

/** Filters available for a follow-up scan. */
export const SCAN_MODES = [
    { id: "exact", label: "Exact value", needsValue: true },
    { id: "changed", label: "Changed value", needsValue: false },
    { id: "unchanged", label: "Unchanged value", needsValue: false },
    { id: "increased", label: "Increased value", needsValue: false },
    { id: "decreased", label: "Decreased value", needsValue: false },
];

export const PAGE_SIZE = 100;

export function formatAddress(address) {
    if (address === null || address === undefined) return "—";
    return `0x${Number(address).toString(16).toUpperCase().padStart(8, "0")}`;
}

export function formatValue(value, type) {
    if (value === null || value === undefined) return "??";
    if (type === "float" || type === "double") {
        return Number.isInteger(value) ? value.toFixed(1) : String(value);
    }
    return String(value);
}

export function formatBytes(bytes) {
    if (!bytes) return "0 MB";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1048576).toFixed(0)} MB`;
    return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export function formatDuration(ms) {
    if (ms === null || ms === undefined) return "—";
    return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
}

/** Accepts decimal or 0x-prefixed hex so addresses/values can be typed either way. */
export function parseNumberInput(raw) {
    const text = String(raw ?? "").trim();
    if (!text) return { ok: false, error: "Enter a value" };
    const value = /^[+-]?0x[0-9a-f]+$/i.test(text) ? parseInt(text, 16) : Number(text);
    if (!Number.isFinite(value)) return { ok: false, error: "Not a valid number" };
    return { ok: true, value };
}
