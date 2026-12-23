import { Fragment, useState, useEffect } from 'react'
import { Save } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'

function fmtRoShort(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || ''
    const [y, m, d] = iso.slice(0, 10).split('-')
    return `${d}.${m}.${y}`
}

export default function ContorizareTab({ config }) {
    const showToast = useUIStore((s) => s.showToast)
    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [taskEdits, setTaskEdits] = useState({})
    const [manEdits, setManEdits] = useState({})
    const [startDate, setStartDate] = useState('')
    const [endDate, setEndDate] = useState('')
    const [showAllDates, setShowAllDates] = useState(false)

    const loadContorizare = async () => {
        if (!config?.id) return
        setLoading(true)
        try {
            const res = await api.get('/admin/site-progress/contorizare', {
                params: {
                    config_id: config.id,
                    start_date: startDate || undefined,
                    end_date: endDate || undefined,
                    limit: showAllDates ? 0 : 14,
                },
            })
            setData(res.data)
            const nextTasks = {}
            const nextMan = {}
            for (const cat of res.data?.categories || []) {
                for (const it of cat.items || []) {
                    nextTasks[it.id] = { start: it.start || '', end: it.end || '', enabled: true }
                    for (const cell of it.daily_cells || []) {
                        if (cell.man > 0) nextMan[`${it.id}__${cell.date}`] = cell.man
                    }
                }
            }
            setTaskEdits(nextTasks)
            setManEdits(nextMan)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la încărcarea contorizării', 'error')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadContorizare()
    }, [config?.id, startDate, endDate, showAllDates])

    const handleSave = async () => {
        if (!config?.id) return
        setSaving(true)
        try {
            await api.put('/admin/site-progress/contorizare', {
                config_id: config.id,
                tracking_tasks: taskEdits,
                tracking_man_by_date: manEdits,
            })
            showToast('Contorizare salvată', 'success')
            loadContorizare()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvare', 'error')
        } finally {
            setSaving(false)
        }
    }

    if (loading && !data) {
        return <div className="ui-card p-8 text-center text-sm text-[var(--ui-label-secondary)]">Se încarcă contorizarea...</div>
    }

    const categories = data?.categories || []
    const gridDates = data?.grid_dates || []

    return (
        <div className="space-y-5">
            {/* Section 1: Construction Mech + DC */}
            <div className="ui-card overflow-hidden">
                <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ui-separator)]">
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--ui-label)]">Construction Mech + DC</h3>
                        <p className="text-xs text-[var(--ui-label-secondary)]">
                            Total și Mounted vin automat din șablon + Daily Reports. Completează Start / End și MAN pentru calculul Product Rate &amp; MAN Needed.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="ui-btn-primary shrink-0 disabled:opacity-60"
                    >
                        <Save className="w-4 h-4" aria-hidden="true" />
                        {saving ? 'Se salvează...' : 'Salvează modificările'}
                    </button>
                </div>

                {categories.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">Nicio activitate configurată.</div>
                ) : (
                    <div className="overflow-x-auto" tabIndex={0}>
                        <table className="apple-table w-full text-left border-collapse">
                            <thead>
                                <tr>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)]">Cat.</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)]">Task</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Mounted Avrg.</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Total</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)]">Start</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)]">End</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Days</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Daily Target</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">To Mount</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Mounted</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">%</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Product Rate</th>
                                    <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">MAN Needed</th>
                                </tr>
                            </thead>
                            <tbody>
                                {categories.map((cat) =>
                                    (cat.items || []).map((it, idx) => {
                                        const tEdit = taskEdits[it.id] || { start: '', end: '' }
                                        return (
                                            <tr key={it.id}>
                                                <td className="px-3 py-2 text-xs font-semibold text-[var(--ui-label-secondary)] align-top whitespace-nowrap">
                                                    {idx === 0 ? cat.name : ''}
                                                </td>
                                                <td className="px-3 py-2 text-xs font-medium text-[var(--ui-label)] min-w-[180px]">
                                                    {it.name}
                                                    <div className="text-[10px] text-[var(--ui-label-tertiary)]">{it.unit}</div>
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                    {it.mounted_avg != null ? it.mounted_avg : '—'}
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label)]">
                                                    {Number(it.planned || 0).toLocaleString('ro-RO')}
                                                </td>
                                                <td className="px-2 py-1.5">
                                                    <input
                                                        type="date"
                                                        aria-label={`Start ${it.name}`}
                                                        value={tEdit.start || ''}
                                                        onChange={(e) =>
                                                            setTaskEdits((p) => ({ ...p, [it.id]: { ...tEdit, start: e.target.value } }))
                                                        }
                                                        className="px-2.5 py-1 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs tabular-nums text-[var(--ui-label)]"
                                                    />
                                                </td>
                                                <td className="px-2 py-1.5">
                                                    <input
                                                        type="date"
                                                        aria-label={`End ${it.name}`}
                                                        value={tEdit.end || ''}
                                                        onChange={(e) =>
                                                            setTaskEdits((p) => ({ ...p, [it.id]: { ...tEdit, end: e.target.value } }))
                                                        }
                                                        className="px-2.5 py-1 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs tabular-nums text-[var(--ui-label)]"
                                                    />
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                    {it.days != null ? it.days : '—'}
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                    {it.daily_target != null ? it.daily_target : '—'}
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                    {Number(it.to_mount || 0).toLocaleString('ro-RO')}
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums font-semibold text-right text-[var(--ui-label)]">
                                                    {Number(it.mounted || 0).toLocaleString('ro-RO')}
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    <span className={`inline-block text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full ${
                                                        Number(it.pct) >= 100
                                                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                                            : 'tenant-soft tenant-text'
                                                    }`}>
                                                        {Number(it.pct || 0).toFixed(1)}%
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                    {it.product_rate != null ? it.product_rate : '—'}
                                                </td>
                                                <td className="px-3 py-2 text-xs tabular-nums font-semibold text-right tenant-text">
                                                    {it.man_needed != null ? it.man_needed : '—'}
                                                </td>
                                            </tr>
                                        )
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Section 2: Daily Units · MAN · Rate */}
            {data && (
                <div className="ui-card overflow-hidden">
                    <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--ui-separator)]">
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-[var(--ui-label)]">Daily Units · MAN · Product Rate</h3>
                            <p className="text-xs text-[var(--ui-label-secondary)]">
                                Units vin automat din Daily Reports. Completează MAN (oameni pe activitate) pentru calculul productivității (Rate = Units / MAN).
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                aria-label="De la data"
                                className="h-9 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs tabular-nums text-[var(--ui-label)] outline-none"
                            />
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                aria-label="Până la data"
                                className="h-9 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs tabular-nums text-[var(--ui-label)] outline-none"
                            />
                            <button
                                type="button"
                                onClick={() => setShowAllDates((v) => !v)}
                                className="ui-btn-secondary !h-9 text-xs font-medium"
                            >
                                {showAllDates ? 'Ultimele 14 zile' : `Toate zilele (${data.all_dates_count || 0})`}
                            </button>
                        </div>
                    </div>

                    {gridDates.length === 0 ? (
                        <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">
                            Niciun Daily Report găsit în intervalul selectat.
                        </div>
                    ) : (
                        <div className="overflow-x-auto" tabIndex={0}>
                            <table className="apple-table w-full text-left border-collapse">
                                <thead>
                                    <tr>
                                        <th scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] sticky left-0 bg-[var(--ui-surface)] z-10 min-w-[180px]">
                                            Task
                                        </th>
                                        {gridDates.map((d) => (
                                            <th key={d} colSpan={3} scope="colgroup" className="px-2 py-2 text-[11px] font-bold tabular-nums text-center text-[var(--ui-label)] border-l border-[var(--ui-separator)]">
                                                {fmtRoShort(d)}
                                            </th>
                                        ))}
                                    </tr>
                                    <tr>
                                        <th scope="col" className="px-3 py-1.5 text-[10px] text-[var(--ui-label-tertiary)] sticky left-0 bg-[var(--ui-surface)] z-10">Lucrare</th>
                                        {gridDates.map((d) => (
                                            <Fragment key={`hdr-${d}`}>
                                                <th key={`${d}-u`} scope="col" className="px-1.5 py-1.5 text-[10px] text-center text-[var(--ui-label-secondary)] border-l border-[var(--ui-separator)]">Units</th>
                                                <th key={`${d}-m`} scope="col" className="px-1.5 py-1.5 text-[10px] text-center text-[var(--ui-label-secondary)]">MAN</th>
                                                <th key={`${d}-r`} scope="col" className="px-1.5 py-1.5 text-[10px] text-center text-[var(--ui-label-secondary)]">Rate</th>
                                            </Fragment>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {categories.flatMap((c) => c.items || []).map((it) => (
                                        <tr key={`grid-${it.id}`}>
                                            <td className="px-3 py-2 text-xs font-medium text-[var(--ui-label)] sticky left-0 bg-[var(--ui-surface)] border-r border-[var(--ui-separator)]">
                                                {it.name}
                                            </td>
                                            {(it.daily_cells || []).map((cell) => {
                                                const manKey = `${it.id}__${cell.date}`
                                                const manVal = manEdits[manKey] ?? ''
                                                const rate = Number(manVal) > 0 && cell.units > 0 ? (cell.units / Number(manVal)).toFixed(1) : '—'
                                                return (
                                                    <Fragment key={`cell-frag-${manKey}`}>
                                                        <td key={`${manKey}-u`} className="px-1.5 py-1.5 text-xs tabular-nums text-right text-[var(--ui-label-secondary)] border-l border-[var(--ui-separator)]">
                                                            {cell.units ? cell.units : ''}
                                                        </td>
                                                        <td key={`${manKey}-m`} className="px-1 py-1">
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                aria-label={`MAN ${it.name} ${cell.date}`}
                                                                value={manVal}
                                                                onChange={(e) => {
                                                                    const v = e.target.value
                                                                    setManEdits((p) => {
                                                                        const n = { ...p }
                                                                        if (v === '') delete n[manKey]
                                                                        else n[manKey] = Number(v)
                                                                        return n
                                                                    })
                                                                }}
                                                                className="w-12 px-1.5 py-1 rounded border border-[var(--ui-separator)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs text-center tabular-nums text-[var(--ui-label)]"
                                                            />
                                                        </td>
                                                        <td key={`${manKey}-r`} className="px-1.5 py-1.5 text-xs tabular-nums text-right font-semibold tenant-text">
                                                            {rate}
                                                        </td>
                                                    </Fragment>
                                                )
                                            })}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
