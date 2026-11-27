import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronUp, ChevronDown, ChevronsUpDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100]

/**
 * DataTable — macOS Tahoe style, reusable
 *
 * Props:
 *   columns: [{ key, label, sortable?, render?(row, rowIndex) }]
 *   data: array of row objects
 *   loading?: boolean
 *   defaultPageSize?: number
 *   emptyText?: string
 */
export default function DataTable({
    columns = [],
    data = [],
    loading = false,
    defaultPageSize = 25,
    emptyText,
    searchable = false,
    searchPlaceholder = 'Caută...',
    footer = null,
    onRowClick = null
}) {
    const { t } = useTranslation()
    const [page, setPage] = useState(1)
    const [pageSize, setPageSize] = useState(defaultPageSize)
    const [sortKey, setSortKey] = useState(null)
    const [sortDir, setSortDir] = useState('asc') // 'asc' | 'desc'
    const [searchTerm, setSearchTerm] = useState('')

    // 1. Filter
    const filtered = useMemo(() => {
        if (!searchTerm) return data
        const lower = searchTerm.toLowerCase()
        return data.filter(row => 
            Object.values(row).some(val => 
                val != null && String(val).toLowerCase().includes(lower)
            )
        )
    }, [data, searchTerm])

    // 2. Sort
    const sorted = useMemo(() => {
        if (!sortKey) return filtered
        return [...filtered].sort((a, b) => {
            const av = a[sortKey] ?? ''
            const bv = b[sortKey] ?? ''
            if (av === bv) return 0
            const cmp = av < bv ? -1 : 1
            return sortDir === 'asc' ? cmp : -cmp
        })
    }, [filtered, sortKey, sortDir])

    const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
    const safePage = Math.min(page, totalPages)
    const from = (safePage - 1) * pageSize
    const slice = sorted.slice(from, from + pageSize)

    const handleSort = (key) => {
        if (sortKey === key) {
            setSortDir(d => d === 'asc' ? 'desc' : 'asc')
        } else {
            setSortKey(key)
            setSortDir('asc')
        }
        setPage(1)
    }

    const handlePageSize = (e) => {
        setPageSize(Number(e.target.value))
        setPage(1)
    }

    const SortIcon = ({ col }) => {
        if (!col.sortable) return null
        if (sortKey !== col.key) return <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 ml-1" />
        return sortDir === 'asc'
            ? <ChevronUp className="w-3.5 h-3.5 tenant-text ml-1" />
            : <ChevronDown className="w-3.5 h-3.5 tenant-text ml-1" />
    }

    return (
        <div className="flex flex-col min-h-0">
            {/* Toolbar (Search) */}
            {searchable && (
                <div className="p-4 border-b border-black/[0.06] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02]">
                    <div className="relative max-w-sm">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
                        <input
                            type="text"
                            placeholder={searchPlaceholder}
                            aria-label={searchPlaceholder || 'Caută în tabel'}
                            value={searchTerm}
                            onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
                            className="w-full pl-9 pr-9 py-2 bg-black/[0.04] dark:bg-white/[0.08] border border-transparent focus:border-[var(--tenant-accent)] focus:bg-white dark:focus:bg-[#1c1c1e] rounded-full text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-4 focus:ring-[var(--tenant-accent-soft)] transition-all"
                        />
                        {searchTerm && (
                            <div
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1 px-2 py-1 rounded-full shadow-sm"
                                style={{ backgroundColor: 'var(--tenant-accent)', color: 'var(--tenant-accent-fg)' }}
                            >
                                <span className="text-[10px] font-bold tabular-nums">
                                    {filtered.length}/{data.length}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => { setSearchTerm(''); setPage(1); }}
                                    className="p-0.5 hover:bg-black/15 rounded-full transition-colors ml-0.5 min-w-[20px] min-h-[20px] flex items-center justify-center"
                                    aria-label={t('common.clear') || 'Șterge căutarea'}
                                    title={t('common.clear')}
                                >
                                    <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Table */}
            <div tabIndex={0} role="region" aria-label={searchPlaceholder || 'Tabel de date'} className="overflow-x-auto focus:outline-none">
                <table className="ui-table w-full text-sm text-left">
                    <thead className="text-slate-600 dark:text-slate-300 text-[11px] font-semibold uppercase tracking-[0.04em]">
                        <tr>
                            {/* Row number column */}
                            <th scope="col" className="px-6 py-3.5 text-center w-16 select-none">
                                {t('common.row_number')}
                            </th>
                            {columns.map(col => (
                                <th
                                    scope="col"
                                    key={col.key}
                                    className={[
                                        'px-6 py-3.5 text-left whitespace-nowrap select-none',
                                        col.sortable ? 'cursor-pointer hover:text-[var(--tenant-accent-text)]' : ''
                                    ].join(' ')}
                                    onClick={col.sortable ? () => handleSort(col.key) : undefined}
                                >
                                    <span className="inline-flex items-center">
                                        {col.label}
                                        <SortIcon col={col} />
                                    </span>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="bg-transparent">
                        {loading ? (
                            <tr>
                                <td colSpan={columns.length + 1} className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                                    {t('common.loading')}
                                </td>
                            </tr>
                        ) : slice.length === 0 ? (
                            <tr>
                                <td colSpan={columns.length + 1} className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                                    {emptyText || t('common.no_data')}
                                </td>
                            </tr>
                        ) : (
                            slice.map((row, idx) => (
                                <tr
                                    key={row.id ?? idx}
                                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                                    className={`hover:bg-[var(--ui-row-hover)] transition-colors group ${onRowClick ? 'cursor-pointer' : ''}`}
                                >
                                    <td className="px-6 py-3.5 text-center text-sm font-normal text-slate-600 dark:text-slate-400 tabular-nums">
                                        {from + idx + 1}
                                    </td>
                                    {columns.map(col => (
                                        <td key={col.key} className="px-6 py-3.5 align-middle text-sm font-normal text-slate-800 dark:text-slate-200">
                                            {col.render ? col.render(row, from + idx) : (row[col.key] ?? '—')}
                                        </td>
                                    ))}
                                </tr>
                            ))
                        )}
                    </tbody>
                    {footer && (
                        <tfoot className="bg-black/[0.02] dark:bg-white/[0.03] border-t border-black/[0.06] dark:border-white/[0.08]">
                            {footer}
                        </tfoot>
                    )}
                </table>
            </div>

            {/* Pagination Footer */}
            <div className="p-4 border-t border-black/[0.06] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] flex flex-col sm:flex-row justify-between items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300 rounded-b-[20px]">
                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                        <span className="uppercase tracking-wide">Afișează</span>
                        <select
                            value={pageSize}
                            onChange={handlePageSize}
                            aria-label="Rânduri pe pagină"
                            className="bg-white dark:bg-[#1C1C1E] border border-[var(--ui-separator-strong)] text-slate-700 dark:text-slate-200 rounded-full px-3 py-1 font-semibold focus:ring-2 focus:ring-[var(--tenant-accent)] outline-none"
                        >
                            {[10, 15, 25, 50, 9999].map(s => (
                                <option key={s} value={s}>{s === 9999 ? 'Toți' : s}</option>
                            ))}
                        </select>
                    </div>
                    <span className="hidden sm:inline">Total înregistrări: <strong className="text-slate-800 dark:text-slate-100 tabular-nums">{sorted.length}</strong></span>
                </div>
                <div className="flex items-center gap-4">
                    <span className="tabular-nums">Pagina {safePage} din {totalPages || 1}</span>
                    <div className="flex gap-1">
                        <button
                            type="button"
                            onClick={() => setPage(p => Math.max(1, p - 1))}
                            disabled={safePage <= 1}
                            aria-label="Pagina anterioară"
                            className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 transition-colors"
                        >
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                            disabled={safePage >= totalPages || totalPages === 0}
                            aria-label="Pagina următoare"
                            className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 transition-colors"
                        >
                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
