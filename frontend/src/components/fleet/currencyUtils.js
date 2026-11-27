const CURRENCY_ORDER = ['EUR', 'RON', 'HUF'];

/**
 * Normalize a currency code with EUR fallback.
 */
export function normalizeCurrency(code) {
    const cleaned = String(code || 'EUR').trim().toUpperCase();
    return cleaned || 'EUR';
}

/**
 * Format a numeric amount using tabular Romanian locale decimals (e.g., 1.250,50).
 */
export function formatAmount(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return '0,00';
    return num.toLocaleString('ro-RO', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

/**
 * Sort [currency, amount] entries cleanly with EUR, RON, HUF first, then alphabetical.
 */
export function sortCurrencyEntries(byCurrency = {}) {
    return Object.entries(byCurrency || {})
        .filter(([, amount]) => Number.isFinite(Number(amount)))
        .sort(([a], [b]) => {
            const idxA = CURRENCY_ORDER.indexOf(a);
            const idxB = CURRENCY_ORDER.indexOf(b);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.localeCompare(b);
        });
}

/**
 * Group fuel entries by normalized currency code and sum total_cost per currency.
 */
export function groupCostsByCurrency(entries = []) {
    const totals = {};
    for (const entry of entries) {
        const curr = normalizeCurrency(entry?.currency);
        const amount = Number(entry?.total_cost) || 0;
        totals[curr] = (totals[curr] || 0) + amount;
    }
    return sortCurrencyEntries(totals);
}

/**
 * Format a currency map or sorted pairs into a human-readable string (e.g., "250,50 EUR · 410,00 RON").
 */
export function formatCurrencyMapText(byCurrency, suffix = '', fallback = '0,00') {
    const sorted = Array.isArray(byCurrency) ? byCurrency : sortCurrencyEntries(byCurrency);
    if (sorted.length === 0) return fallback;
    return sorted
        .map(([curr, amt]) => `${formatAmount(amt)} ${curr}${suffix}`)
        .join(' · ');
}
