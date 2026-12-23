import { useState, useEffect, useRef } from 'react'
import { Clock, BarChart3, History, Plus, X, Lock, Unlock } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import { formatMoney, formatCurrencyMap } from './PayrollHelpers'
import SearchableSelect from '../SearchableSelect'

export default function PayrollInsightsTab({ mode, month, confidential, onSelectMonth }) {
    const showToast = useUIStore((s) => s.showToast)
    const [year, setYear] = useState(Number((month || '2026-11').slice(0, 4)))
    const [timeBankRows, setTimeBankRows] = useState([])
    const [annualData, setAnnualData] = useState(null)
    const [auditLogs, setAuditLogs] = useState([])
    const [loading, setLoading] = useState(false)
    const reqIdRef = useRef(0)

    // Action modal for Time Bank
    const [actionTarget, setActionTarget] = useState(null)
    const [actionForm, setActionForm] = useState({ bank_kind: 'work', action_type: 'payout', hours_delta: '', note: '' })

    const fetchData = async (signal = undefined) => {
        const myReq = ++reqIdRef.current
        setLoading(true)
        try {
            if (mode === 'timebank') {
                const res = await api.get('/admin/payroll/time-bank', { params: { year: String(year) }, signal })
                if (reqIdRef.current === myReq) setTimeBankRows(res.data?.rows || [])
            } else if (mode === 'annual') {
                const res = await api.get('/admin/payroll/annual', { params: { year }, signal })
                if (reqIdRef.current === myReq) setAnnualData(res.data)
            } else if (mode === 'history') {
                const res = await api.get('/admin/payroll/audit-logs', { params: { limit: 150 }, signal })
                if (reqIdRef.current === myReq) setAuditLogs(res.data?.logs || [])
            }
        } catch (err) {
            if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || reqIdRef.current !== myReq) return
            showToast(err.response?.data?.detail || 'Eroare la încărcare', 'error')
        } finally {
            if (reqIdRef.current === myReq) setLoading(false)
        }
    }

    useEffect(() => {
        const controller = new AbortController()
        fetchData(controller.signal)
        return () => controller.abort()
    }, [mode, year, month])

    const submitTimeBankAction = async (e) => {
        e.preventDefault()
        if (!actionTarget || !actionForm.hours_delta) return
        try {
            await api.post('/admin/payroll/time-bank/action', {
                profile_id: actionTarget.profile_id,
                month,
                bank_kind: actionForm.bank_kind,
                action_type: actionForm.action_type,
                hours_delta: Number(actionForm.hours_delta),
                note: actionForm.note,
            })
            showToast('Mișcare înregistrată în banca de timp', 'success')
            setActionTarget(null)
            fetchData()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvare', 'error')
        }
    }

    if (mode === 'timebank') {
        return (
            <div className="space-y-4">
                <div className="ui-card overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--ui-separator)] flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-bold text-[var(--ui-label)] flex items-center gap-2">
                                <Clock className="w-4 h-4 tenant-text" aria-hidden="true" />
                                Bancă de timp & Condus ({year})
                            </h2>
                            <p className="text-xs text-[var(--ui-label-secondary)]">
                                Orele lucrate peste 207 h/lună și orele de condus acumulate din octombrie {year}.
                            </p>
                        </div>
                        <SearchableSelect
                            value={String(year)}
                            onChange={(val) => setYear(Number(val))}
                            showEmptyOption={false}
                            autoWidth={true}
                            options={[
                                { value: '2026', label: '2026' },
                                { value: '2025', label: '2025' },
                            ]}
                            triggerClassName="!min-h-[36px] !py-1 !bg-[var(--ui-surface-subtle)] !text-xs font-semibold tabular-nums"
                        />
                    </div>

                    <div className="overflow-x-auto">
                        <table className="apple-table w-full text-sm text-left">
                            <thead>
                                <tr className="text-[11px] font-bold uppercase tracking-wider">
                                    <th className="px-4 py-3">Angajat</th>
                                    <th className="px-3 py-3 text-right">Ore acumulate</th>
                                    <th className="px-3 py-3 text-right">Sold lucru</th>
                                    <th className="px-3 py-3 text-right">Condus acumulat</th>
                                    <th className="px-3 py-3 text-right">Sold condus</th>
                                    <th className="px-4 py-3 text-right">Acțiuni</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--ui-separator)]">
                                {timeBankRows.map((r) => (
                                    <tr key={r.profile_id}>
                                        <td className="px-4 py-3 font-medium">
                                            {r.full_name}
                                            {!r.is_active && <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-400">Inactiv</span>}
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums">{r.accumulated_work.toFixed(2)} h</td>
                                        <td className="px-3 py-3 text-right tabular-nums font-bold tenant-text">{r.sold_work.toFixed(2)} h</td>
                                        <td className="px-3 py-3 text-right tabular-nums">{r.accumulated_driving.toFixed(2)} h</td>
                                        <td className="px-3 py-3 text-right tabular-nums font-bold text-emerald-600 dark:text-emerald-400">{r.sold_driving.toFixed(2)} h</td>
                                        <td className="px-4 py-3 text-right">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActionTarget(r)
                                                    setActionForm({ bank_kind: 'work', action_type: 'payout', hours_delta: '', note: '' })
                                                }}
                                                className="ui-btn-secondary !h-8 text-xs"
                                            >
                                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                                Plătește / Ajustează
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {actionTarget && (
                    <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setActionTarget(null)}>
                        <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
                            <div className="ui-sheet-header px-6 py-4 flex items-center justify-between">
                                <h3 className="text-base font-bold">Bancă timp · {actionTarget.full_name}</h3>
                                <button type="button" aria-label="Închide" onClick={() => setActionTarget(null)} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1]">
                                    <X className="w-4 h-4" aria-hidden="true" />
                                </button>
                            </div>
                            <form onSubmit={submitTimeBankAction} className="p-6 space-y-4">
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Tip bancă</label>
                                        <SearchableSelect
                                            value={actionForm.bank_kind}
                                            onChange={(val) => setActionForm({ ...actionForm, bank_kind: val })}
                                            showEmptyOption={false}
                                            options={[
                                                { value: 'work', label: 'Ore muncă' },
                                                { value: 'driving', label: 'Ore condus' },
                                            ]}
                                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Acțiune</label>
                                        <SearchableSelect
                                            value={actionForm.action_type}
                                            onChange={(val) => setActionForm({ ...actionForm, action_type: val })}
                                            showEmptyOption={false}
                                            options={[
                                                { value: 'payout', label: 'Plată / Scădere ore' },
                                                { value: 'add', label: 'Adaugă ore' },
                                            ]}
                                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Număr ore</label>
                                    <input type="number" step="0.01" required value={actionForm.hours_delta} onChange={(e) => setActionForm({ ...actionForm, hours_delta: e.target.value })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Notă</label>
                                    <input type="text" value={actionForm.note} onChange={(e) => setActionForm({ ...actionForm, note: e.target.value })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm outline-none" placeholder="ex. Achitat bancă timp" />
                                </div>
                                <div className="flex justify-end gap-2">
                                    <button type="button" onClick={() => setActionTarget(null)} className="ui-btn-secondary">Anulează</button>
                                    <button type="submit" className="ui-btn-primary">Salvează</button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}
            </div>
        )
    }

    if (mode === 'annual') {
        const summary = annualData?.summary || {}
        const months = annualData?.months || []
        const employees = annualData?.employees || []

        return (
            <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-base font-bold text-[var(--ui-label)] flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 tenant-text" aria-hidden="true" />
                        Raport anual · {year}
                    </h2>
                    <SearchableSelect
                        value={String(year)}
                        onChange={(val) => setYear(Number(val))}
                        showEmptyOption={false}
                        autoWidth={true}
                        options={[
                            { value: '2026', label: '2026' },
                            { value: '2025', label: '2025' },
                        ]}
                        triggerClassName="!min-h-[36px] !py-1 !bg-[var(--ui-surface)] !text-xs font-semibold tabular-nums"
                    />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                    <div className="ui-card p-4">
                        <p className="text-2xl font-bold tabular-nums">{summary.employees_in_year || 0}</p>
                        <p className="text-xs text-[var(--ui-label-secondary)]">Angajați în an</p>
                    </div>
                    <div className="ui-card p-4">
                        <p className="text-2xl font-bold tabular-nums">{(summary.hours_worked || 0).toLocaleString('ro-RO')} h</p>
                        <p className="text-xs text-[var(--ui-label-secondary)]">Ore lucrate</p>
                    </div>
                    <div className="ui-card p-4">
                        <p className="text-2xl font-bold tabular-nums">{(summary.driving_hours || 0).toLocaleString('ro-RO')} h</p>
                        <p className="text-xs text-[var(--ui-label-secondary)]">Ore condus</p>
                    </div>
                    <div className="ui-card p-4">
                        <p className="text-base font-bold tabular-nums">
                            {confidential ? '•••' : (summary.total_display || '0 €')}
                        </p>
                        <p className="text-xs text-[var(--ui-label-secondary)]">
                            Total anual {Object.keys(summary.totals_by_currency || {}).length > 1 ? `(${formatCurrencyMap(summary.totals_by_currency, confidential)})` : ''}
                        </p>
                    </div>
                    <div className="ui-card p-4">
                        <p className="text-2xl font-bold tabular-nums">{summary.paid_marks || 0}</p>
                        <p className="text-xs text-[var(--ui-label-secondary)]">Plăți marcate</p>
                    </div>
                </div>

                {/* 12 Months Summary */}
                <div className="ui-card overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[var(--ui-separator)] font-bold text-sm">
                        Salarizare {year} pe luni
                    </div>
                    <div className="overflow-x-auto">
                        <table className="apple-table w-full text-sm text-left">
                            <thead>
                                <tr className="text-[11px] font-bold uppercase tracking-wider">
                                    <th className="px-4 py-3">Luna</th>
                                    <th className="px-3 py-3 text-right">Angajați</th>
                                    <th className="px-3 py-3 text-right">Ore</th>
                                    <th className="px-3 py-3 text-right">Condus</th>
                                    <th className="px-3 py-3 text-right">Plătiți</th>
                                    <th className="px-3 py-3 text-right">Total</th>
                                    <th className="px-4 py-3 text-right">Stare lună</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--ui-separator)]">
                                {months.map((m) => (
                                    <tr key={m.month}>
                                        <td className="px-4 py-2.5">
                                            <button type="button" onClick={() => onSelectMonth(m.month)} className="font-semibold tenant-text hover:underline">
                                                {m.label}
                                            </button>
                                        </td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{m.employees_count}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{m.hours_worked}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{m.driving_hours}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{m.paid_count}/{m.employees_count}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums font-bold">
                                            {confidential ? '•••' : m.total_display}
                                        </td>
                                        <td className="px-4 py-2.5 text-right">
                                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ui-label-secondary)]">
                                                {m.is_locked ? <Lock className="w-3 h-3" aria-hidden="true" /> : <Unlock className="w-3 h-3" aria-hidden="true" />}
                                                {m.is_locked ? 'Închisă' : 'Deschisă'}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Per Employee Annual Table */}
                <div className="ui-card overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-[var(--ui-separator)] font-bold text-sm">
                        Total pe angajat în {year} ({employees.length})
                    </div>
                    <div className="overflow-x-auto max-h-[420px]">
                        <table className="apple-table w-full text-sm text-left">
                            <thead>
                                <tr className="text-[11px] font-bold uppercase tracking-wider">
                                    <th className="px-4 py-3">Angajat</th>
                                    <th className="px-3 py-3 text-right">Luni cu date</th>
                                    <th className="px-3 py-3 text-right">Ore</th>
                                    <th className="px-3 py-3 text-right">Condus</th>
                                    <th className="px-3 py-3 text-right">Total anual</th>
                                    <th className="px-4 py-3 text-right">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--ui-separator)]">
                                {employees.map((e) => (
                                    <tr key={e.profile_id}>
                                        <td className="px-4 py-2.5 font-medium">{e.full_name}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{e.months_with_data}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{e.hours_worked}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums">{e.driving_hours}</td>
                                        <td className="px-3 py-2.5 text-right tabular-nums font-bold">{formatMoney(e.total_annual, e.currency_symbol, confidential)}</td>
                                        <td className="px-4 py-2.5 text-right text-xs">
                                            {e.is_active ? 'Activ' : (e.end_date ? `Inactiv din ${e.end_date}` : 'Inactiv')}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        )
    }

    // Audit History Log
    return (
        <div className="ui-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--ui-separator)] flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--ui-label)] flex items-center gap-2">
                    <History className="w-4 h-4 tenant-text" aria-hidden="true" />
                    Istoric modificări & importuri
                </h2>
                {loading && <span className="text-xs text-[var(--ui-label-tertiary)]">Se încarcă...</span>}
            </div>
            <div className="divide-y divide-[var(--ui-separator)] max-h-[600px] overflow-y-auto">
                {auditLogs.map((l) => (
                    <div key={l.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                            <span className="font-bold text-[var(--ui-label)] mr-2">{l.action}</span>
                            <span className="text-[var(--ui-label-secondary)]">{l.details}</span>
                        </div>
                        <div className="text-[var(--ui-label-tertiary)] tabular-nums shrink-0">
                            {l.admin_name || 'Admin'} · {new Date(l.created_at).toLocaleString('ro-RO')}
                        </div>
                    </div>
                ))}
                {auditLogs.length === 0 && (
                    <div className="px-5 py-8 text-center text-sm text-[var(--ui-label-tertiary)]">Nu există modificări înregistrate încă.</div>
                )}
            </div>
        </div>
    )
}
