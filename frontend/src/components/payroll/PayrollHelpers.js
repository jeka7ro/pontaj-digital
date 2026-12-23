export const MONTH_LABELS_RO = {
    '01': 'Ianuarie',
    '02': 'Februarie',
    '03': 'Martie',
    '04': 'Aprilie',
    '05': 'Mai',
    '06': 'Iunie',
    '07': 'Iulie',
    '08': 'August',
    '09': 'Septembrie',
    '10': 'Octombrie',
    '11': 'Noiembrie',
    '12': 'Decembrie',
}

export function formatMonthLabel(monthStr) {
    if (!monthStr || !monthStr.includes('-')) return monthStr || ''
    const [y, m] = monthStr.split('-')
    return `${MONTH_LABELS_RO[m] || m} ${y}`
}

export function shiftMonth(monthStr, delta) {
    const [y, m] = (monthStr || '2026-11').split('-').map(Number)
    const d = new Date(y, m - 1 + delta, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function formatMoney(val, symbol = '€', confidential = false) {
    if (confidential) return `••• ${symbol}`
    const num = Number(val || 0)
    return `${num.toLocaleString('ro-RO', { minimumFractionDigits: num % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })} ${symbol}`
}

export function formatCurrencyMap(mapObj, confidential = false) {
    if (confidential) return '•••'
    if (!mapObj || Object.keys(mapObj).length === 0) return '0 €'
    const entries = Object.entries(mapObj).filter(([, v]) => Math.abs(v) > 0.001)
    if (entries.length === 0) return '0 €'
    return entries.map(([curr, val]) => formatMoney(val, curr === 'EUR' ? '€' : 'lei', false)).join(' · ')
}

export function getInitials(name) {
    if (!name) return '?'
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('')
}

export function getMatrixCellBadge(val) {
    const s = (val || '').trim().toUpperCase()
    if (!s) return 'bg-transparent text-slate-400 dark:text-slate-600'
    if (s === 'P') return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-semibold'
    if (s === 'CO') return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25 font-semibold'
    if (s === 'A') return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-semibold'
    if (s === 'CM') return 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/25 font-semibold'
    if (s === 'ABS') return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25 font-semibold'
    return 'bg-black/[0.04] dark:bg-white/[0.07] text-[var(--ui-label)] font-semibold'
}

export const PAYMENT_STATUS_META = {
    de_calculat: { label: 'De calculat', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border border-slate-500/20' },
    calculat: { label: 'Calculat', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25' },
    platit: { label: 'Plătit', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25' },
}
