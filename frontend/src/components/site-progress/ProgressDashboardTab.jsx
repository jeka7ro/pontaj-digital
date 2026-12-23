import { useState } from 'react'
import { BarChart3, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, FileText, Truck, Users } from 'lucide-react'

function fmtNum(n) {
    return Number(n || 0).toLocaleString('ro-RO', { maximumFractionDigits: 2 })
}

export default function ProgressDashboardTab({ overview, loading }) {
    const [collapsed, setCollapsed] = useState({})

    if (loading && !overview) {
        return (
            <div className="ui-card p-8 text-center text-sm text-[var(--ui-label-secondary)]">
                Se încarcă datele de progres pentru șantier...
            </div>
        )
    }

    if (!overview) {
        return (
            <div className="ui-card p-8 text-center text-sm text-[var(--ui-label-secondary)]">
                Selectează un șantier pentru a vedea progresul.
            </div>
        )
    }

    const categories = overview.categories || []
    const timeline = overview.timeline || []
    const maxStaff = Math.max(1, ...timeline.map((t) => Number(t.staff || 0)))

    const toggleCat = (id) => {
        setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
    }

    return (
        <div className="space-y-5">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="ui-card p-4 min-w-0">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Progres general</span>
                        <div className="w-8 h-8 rounded-xl tenant-soft tenant-text flex items-center justify-center shrink-0">
                            <BarChart3 className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">
                        {Number(overview.overall_pct || 0).toFixed(1)}%
                    </p>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                        <div
                            className="h-full rounded-full transition-all"
                            style={{
                                width: `${Math.min(100, Math.max(0, Number(overview.overall_pct || 0)))}%`,
                                backgroundColor: 'var(--tenant-accent)',
                            }}
                        />
                    </div>
                </div>

                <div className="ui-card p-4 min-w-0">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Daily Reports salvate</span>
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">
                        {overview.daily_reports_count || 0}
                    </p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-0.5 tabular-nums truncate">
                        Ultimul raport: {overview.last_report_date || '—'}
                    </p>
                </div>

                <div className="ui-card p-4 min-w-0">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Weekly Reports</span>
                        <div className="w-8 h-8 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                            <CalendarDays className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">
                        {overview.weekly_reports_count || 0}
                    </p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-0.5 truncate">
                        Săptămâni KW agregate
                    </p>
                </div>

                <div className="ui-card p-4 min-w-0">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Categorii de lucrări</span>
                        <div className="w-8 h-8 rounded-xl tenant-soft tenant-text flex items-center justify-center shrink-0">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">
                        {categories.length}
                    </p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-0.5 truncate">
                        Client: {overview.client_name || 'Nespecificat'}
                    </p>
                </div>
            </div>

            {/* Recent Manpower & Equipment Timeline */}
            {timeline.length > 0 && (
                <div className="ui-card p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-[var(--ui-label)]">
                                Evoluție personal &amp; utilaje (ultimele {timeline.length} zile raportate)
                            </h3>
                            <p className="text-xs text-[var(--ui-label-secondary)]">
                                Oameni pe șantier și utilaje active extrase din Daily Reports
                            </p>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-[var(--ui-label-secondary)]">
                            <span className="inline-flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 tenant-text" aria-hidden="true" /> Personal
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                                <Truck className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" /> Utilaje
                            </span>
                        </div>
                    </div>

                    <div className="overflow-x-auto pb-1" tabIndex={0}>
                        <div className="flex items-end gap-1.5 min-w-[560px] h-32 pt-4">
                            {timeline.map((pt) => {
                                const hPct = Math.max(8, Math.round((Number(pt.staff || 0) / maxStaff) * 100))
                                return (
                                    <div key={pt.date} className="flex-1 min-w-[20px] flex flex-col items-center gap-1 group">
                                        <span className="text-[10px] font-semibold tabular-nums text-[var(--ui-label-secondary)]">
                                            {pt.staff}
                                        </span>
                                        <div className="w-full max-w-[24px] h-20 flex items-end justify-center rounded-md bg-black/[0.04] dark:bg-white/[0.05] overflow-hidden">
                                            <div
                                                className="w-full rounded-t-md transition-all"
                                                style={{
                                                    height: `${hPct}%`,
                                                    backgroundColor: 'var(--tenant-accent)',
                                                }}
                                                title={`${pt.date}: ${pt.staff} oameni, ${pt.machines} utilaje`}
                                            />
                                        </div>
                                        <span className="text-[9px] tabular-nums text-[var(--ui-label-tertiary)]">
                                            {pt.date.slice(5)}
                                        </span>
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Category Breakdown */}
            <div className="space-y-3">
                {categories.length === 0 ? (
                    <div className="ui-card p-6 text-center text-sm text-[var(--ui-label-secondary)]">
                        Acest șantier nu are încă categorii de lucrări configurate. Poți adăuga din tabul „Șantiere &amp; Șabloane” sau clona un șablon existent.
                    </div>
                ) : (
                    categories.map((cat) => {
                        const isClosed = Boolean(collapsed[cat.id])
                        const items = cat.items || []
                        return (
                            <div key={cat.id || cat.name} className="ui-card overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => toggleCat(cat.id || cat.name)}
                                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                                >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        {isClosed ? (
                                            <ChevronRight className="w-4 h-4 text-[var(--ui-label-tertiary)] shrink-0" aria-hidden="true" />
                                        ) : (
                                            <ChevronDown className="w-4 h-4 text-[var(--ui-label-tertiary)] shrink-0" aria-hidden="true" />
                                        )}
                                        <span className="font-semibold text-sm text-[var(--ui-label)] truncate">
                                            {cat.name}
                                        </span>
                                        <span className="text-xs text-[var(--ui-label-tertiary)] tabular-nums shrink-0">
                                            ({items.length} lucrări)
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-3 shrink-0">
                                        <div className="hidden sm:block w-32 h-2 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                                            <div
                                                className="h-full rounded-full"
                                                style={{
                                                    width: `${Math.min(100, Number(cat.pct || 0))}%`,
                                                    backgroundColor: Number(cat.pct) >= 100 ? '#10b981' : 'var(--tenant-accent)',
                                                }}
                                            />
                                        </div>
                                        <span className="text-xs font-bold tabular-nums px-2.5 py-1 rounded-full tenant-soft tenant-text">
                                            {Number(cat.pct || 0).toFixed(1)}%
                                        </span>
                                    </div>
                                </button>

                                {!isClosed && items.length > 0 && (
                                    <div className="overflow-x-auto border-t border-[var(--ui-separator)]" tabIndex={0}>
                                        <table className="apple-table w-full text-left border-collapse">
                                            <thead>
                                                <tr>
                                                    <th scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Lucrare</th>
                                                    <th scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Planificat</th>
                                                    <th scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Executat</th>
                                                    <th scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Rămas</th>
                                                    <th scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Progres</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {items.map((it) => (
                                                    <tr key={it.id || it.name}>
                                                        <td className="px-4 py-2.5 text-sm font-medium text-[var(--ui-label)]">
                                                            {it.name}
                                                            <span className="ml-2 text-[11px] font-normal text-[var(--ui-label-tertiary)]">
                                                                {it.unit}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-2.5 text-sm tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                            {fmtNum(it.planned)}
                                                        </td>
                                                        <td className="px-4 py-2.5 text-sm tabular-nums font-semibold text-right text-[var(--ui-label)]">
                                                            {fmtNum(it.mounted)}
                                                        </td>
                                                        <td className="px-4 py-2.5 text-sm tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                            {fmtNum(it.to_mount)}
                                                        </td>
                                                        <td className="px-4 py-2.5 text-right">
                                                            <span className={`inline-block text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full ${
                                                                Number(it.pct) >= 100
                                                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                                                    : 'tenant-soft tenant-text'
                                                            }`}>
                                                                {Number(it.pct || 0).toFixed(1)}%
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )
                    })
                )}
            </div>
        </div>
    )
}
