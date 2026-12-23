import { useState, useMemo, useEffect } from 'react'
import {
    Users, Clock, Car, ShieldAlert, Search, Copy, Lock, Unlock,
    FileSpreadsheet, FileText, Plus, Edit2, X, Trash2, CheckCircle2, AlertTriangle
} from 'lucide-react'
import {
    formatMoney,
    formatCurrencyMap,
    getInitials,
    PAYMENT_STATUS_META,
} from './PayrollHelpers'
import SearchableSelect from '../SearchableSelect'

export default function PayrollCentralizatorTab({
    data,
    month,
    limitMode,
    onLimitModeChange,
    confidential,
    onRefresh,
    onExportExcel,
    onExportPayslips,
    onCopyMonth,
    onToggleLock,
    onUpdateRecord,
    onAddTransaction,
    onDeleteTransaction,
    onCreateProfile,
    showOnlyWarnings = false,
}) {
    const [search, setSearch] = useState('')
    const [sortBy, setSortBy] = useState('name')
    const [categoryFilter, setCategoryFilter] = useState('all')
    const [onlyInactive, setOnlyInactive] = useState(false)
    const [onlyWarnFilter, setOnlyWarnFilter] = useState(showOnlyWarnings)

    const [editRow, setEditRow] = useState(null)
    const [editForm, setEditForm] = useState({})
    const [txForm, setTxForm] = useState({ tx_type: 'advance', amount: '', tx_date: '', note: '' })
    const [saving, setSaving] = useState(false)

    const [showAddProfile, setShowAddProfile] = useState(false)
    const [newProf, setNewProf] = useState({ full_name: '', category: 'teren', hourly_rate: 12, monthly_salary: 0, currency: 'EUR' })

    useEffect(() => {
        setOnlyWarnFilter(showOnlyWarnings)
    }, [showOnlyWarnings])

    useEffect(() => {
        const handleKey = (e) => {
            if (e.key === 'Escape') {
                setEditRow(null)
                setShowAddProfile(false)
            }
        }
        window.addEventListener('keydown', handleKey)
        return () => window.removeEventListener('keydown', handleKey)
    }, [])

    const rows = data?.rows || []
    const kpis = data?.kpis || {}
    const isLocked = Boolean(data?.is_locked)

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase()
        let list = rows.filter((r) => {
            if (onlyInactive && r.is_active) return false
            if (categoryFilter !== 'all' && r.category !== categoryFilter) return false
            if (onlyWarnFilter && !r.needs_review) return false
            if (q && !r.full_name.toLowerCase().includes(q)) return false
            return true
        })

        list = [...list].sort((a, b) => {
            if (sortBy === 'hours_desc') return b.hours_worked - a.hours_worked
            if (sortBy === 'salary_desc') return b.salariu_real - a.salariu_real
            return a.full_name.localeCompare(b.full_name, 'ro')
        })
        return list
    }, [rows, search, sortBy, categoryFilter, onlyInactive, onlyWarnFilter])

    const openEdit = (row) => {
        setEditRow(row)
        setEditForm({
            hours_worked: row.hours_worked,
            driving_hours: row.driving_hours,
            hourly_rate: row.hourly_rate,
            monthly_salary: row.monthly_salary,
            currency: row.currency,
            bonus: row.bonus,
            legacy_deductions: row.legacy_deductions,
            payment_status: row.payment_status,
            payment_date: row.payment_date || '',
            notes: row.notes || '',
            private_notes: row.private_notes || '',
        })
        setTxForm({ tx_type: 'advance', amount: '', tx_date: new Date().toISOString().slice(0, 10), note: '' })
    }

    // Keep editRow synchronized after transaction mutations refresh data
    useEffect(() => {
        if (editRow) {
            const updated = rows.find((r) => r.profile_id === editRow.profile_id)
            if (updated) setEditRow(updated)
        }
    }, [rows])

    const handleSaveEdit = async (e) => {
        e.preventDefault()
        if (!editRow) return
        setSaving(true)
        try {
            await onUpdateRecord(editRow.profile_id, editForm)
            setEditRow(null)
        } finally {
            setSaving(false)
        }
    }

    const handleAddTx = async (e) => {
        e.preventDefault()
        if (!editRow || !txForm.amount) return
        setSaving(true)
        try {
            await onAddTransaction({
                profile_id: editRow.profile_id,
                month,
                tx_type: txForm.tx_type,
                amount: Number(txForm.amount),
                tx_date: txForm.tx_date || undefined,
                note: txForm.note || undefined,
            })
            setTxForm((p) => ({ ...p, amount: '', note: '' }))
        } finally {
            setSaving(false)
        }
    }

    const handleCreateProf = async (e) => {
        e.preventDefault()
        if (!newProf.full_name.trim()) return
        setSaving(true)
        try {
            await onCreateProfile(newProf)
            setShowAddProfile(false)
            setNewProf({ full_name: '', category: 'teren', hourly_rate: 12, monthly_salary: 0, currency: 'EUR' })
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="space-y-5">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
                <div className="ui-card p-4">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Angajați activi</span>
                        <div className="w-8 h-8 rounded-xl tenant-soft tenant-text flex items-center justify-center">
                            <Users className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">{kpis.active_count || 0}</p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-0.5 tabular-nums">
                        {kpis.paid_count || 0}/{kpis.total_rows || 0} plătiți în lună
                    </p>
                </div>

                <div className="ui-card p-4">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Ore lucrate</span>
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                            <Clock className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">{(kpis.total_hours || 0).toLocaleString('ro-RO')} h</p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-0.5 tabular-nums">
                        Plătibile: {(kpis.total_payable_hours || 0).toLocaleString('ro-RO')} h
                    </p>
                </div>

                <div className="ui-card p-4">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Ore condus</span>
                        <div className="w-8 h-8 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                            <Car className="w-4 h-4" aria-hidden="true" />
                        </div>
                    </div>
                    <p className="text-2xl font-bold tabular-nums text-[var(--ui-label)]">{(kpis.total_driving_hours || 0).toLocaleString('ro-RO')} h</p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-0.5 tabular-nums">
                        Ipotetic: {formatCurrencyMap(kpis.totals_by_currency?.diferenta_condus, confidential)}
                    </p>
                </div>

                <div className="ui-card p-4">
                    <label htmlFor="limit-mode-select" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-2">
                        Limită ore normale
                    </label>
                    <SearchableSelect
                        id="limit-mode-select"
                        value={limitMode}
                        onChange={(val) => onLimitModeChange(val)}
                        showEmptyOption={false}
                        options={[
                            { value: 'normal_207', label: 'Normal · maximum 207 h' },
                            { value: 'unlimited', label: 'Nelimitat (fără bancă)' },
                        ]}
                        triggerClassName="!min-h-[36px] !py-1 !bg-[var(--ui-surface-subtle)] !text-xs font-semibold"
                    />
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-1.5">
                        Surplusul intră în bancă de timp
                    </p>
                </div>

                <div className="ui-card p-4">
                    <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-[var(--ui-label-secondary)]">Total salarii calculate</span>
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                    </div>
                    <p className="text-lg font-bold tabular-nums text-[var(--ui-label)]">
                        {formatCurrencyMap(kpis.totals_by_currency?.salariu_real, confidential)}
                    </p>
                    <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-1 tabular-nums">
                        Rest: {formatCurrencyMap(kpis.totals_by_currency?.rest_de_plata, confidential)}
                    </p>
                </div>
            </div>

            {/* Warnings Banner */}
            {(kpis.warnings_count || 0) > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-sm">
                    <div className="flex items-center gap-2 font-medium">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                            <strong>{kpis.warnings_count} angajați</strong> au valori care merită verificate (sold negativ sau tarif lipsă).
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setOnlyWarnFilter((p) => !p)}
                        className="px-3 py-1 rounded-full text-xs font-semibold border border-amber-500/40 bg-white/70 dark:bg-black/20 hover:opacity-90 transition-opacity"
                    >
                        {onlyWarnFilter ? 'Arată toți' : 'Filtrează doar avertizările'}
                    </button>
                </div>
            )}

            {/* Main Table Card */}
            <div className="ui-card overflow-hidden">
                {/* Action & Filter Toolbar */}
                <div className="p-4 sm:p-5 border-b border-[var(--ui-separator)] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative min-w-[220px] flex-1 sm:flex-none sm:w-64">
                            <Search className="w-4 h-4 text-[var(--ui-label-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Caută angajat..."
                                className="w-full h-10 pl-10 pr-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-sm text-[var(--ui-label)] outline-none"
                            />
                        </div>

                        <SearchableSelect
                            value={categoryFilter}
                            onChange={(val) => setCategoryFilter(val)}
                            showEmptyOption={false}
                            autoWidth={true}
                            options={[
                                { value: 'all', label: 'Toți (Teren + TESA)' },
                                { value: 'teren', label: 'Doar Teren' },
                                { value: 'tesa', label: 'Doar TESA' },
                            ]}
                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-xs font-semibold"
                        />

                        <SearchableSelect
                            value={sortBy}
                            onChange={(val) => setSortBy(val)}
                            showEmptyOption={false}
                            autoWidth={true}
                            options={[
                                { value: 'name', label: 'Sortează: Nume' },
                                { value: 'hours_desc', label: 'Ore descrescător' },
                                { value: 'salary_desc', label: 'Salariu descrescător' },
                            ]}
                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-xs font-semibold"
                        />

                        <label className="inline-flex items-center gap-2 px-3 h-10 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-xs font-medium cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={onlyInactive}
                                onChange={(e) => setOnlyInactive(e.target.checked)}
                                className="rounded"
                            />
                            Doar Inactivi
                        </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={onCopyMonth} disabled={isLocked} className="ui-btn-secondary disabled:opacity-50">
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            Copiază din altă lună
                        </button>
                        <button type="button" onClick={onToggleLock} className="ui-btn-secondary">
                            {isLocked ? <Unlock className="w-3.5 h-3.5" aria-hidden="true" /> : <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                            {isLocked ? 'Redeschide luna' : 'Închide luna'}
                        </button>
                        <button type="button" onClick={onExportExcel} className="ui-btn-secondary">
                            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                            Export Excel
                        </button>
                        <button type="button" onClick={() => onExportPayslips(null)} className="ui-btn-primary">
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            Fluturașe PDF
                        </button>
                        <button type="button" onClick={() => setShowAddProfile(true)} className="ui-btn-primary">
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            Adaugă
                        </button>
                    </div>
                </div>

                {/* Data Table */}
                <div className="overflow-x-auto">
                    <table className="apple-table w-full text-sm text-left">
                        <thead>
                            <tr className="text-[11px] font-bold uppercase tracking-wider">
                                <th className="px-4 py-3">Angajat ({filteredRows.length})</th>
                                <th className="px-3 py-3 text-right">Ore</th>
                                <th className="px-3 py-3 text-center">Bancă timp</th>
                                <th className="px-3 py-3 text-center">Bancă condus</th>
                                <th className="px-3 py-3 text-right">Tarif / Fix</th>
                                <th className="px-3 py-3 text-right">Avansuri</th>
                                <th className="px-3 py-3 text-right">Rețineri</th>
                                <th className="px-3 py-3 text-right">Lichidare</th>
                                <th className="px-3 py-3 text-right">Salariu calculat</th>
                                <th className="px-3 py-3 text-right">Salariu cu bancă</th>
                                <th className="px-3 py-3 text-right">Dif. condus</th>
                                <th className="px-3 py-3 text-center">Status</th>
                                <th className="px-4 py-3 text-right">Acțiuni</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ui-separator)]">
                            {filteredRows.map((r) => {
                                const st = PAYMENT_STATUS_META[r.payment_status] || PAYMENT_STATUS_META.de_calculat
                                return (
                                    <tr key={r.profile_id} className="transition-colors">
                                        <td className="px-4 py-3">
                                            <div className="flex items-center gap-3 min-w-[200px]">
                                                <div className="w-9 h-9 rounded-full tenant-soft tenant-text font-bold text-xs flex items-center justify-center shrink-0">
                                                    {getInitials(r.full_name)}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-[var(--ui-label)] truncate">{r.full_name}</div>
                                                    <div className="flex items-center gap-1.5 mt-0.5">
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.is_active ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'}`}>
                                                            {r.is_active ? 'Activ' : 'Inactiv'}
                                                        </span>
                                                        {r.category === 'tesa' && (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold tenant-soft tenant-text">TESA</span>
                                                        )}
                                                        {r.needs_review && (
                                                            <span title={r.warnings.join(', ')} className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                                                <ShieldAlert className="w-3 h-3" aria-hidden="true" /> verifică
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-right font-semibold tabular-nums">
                                            {r.category === 'tesa' ? 'Fix' : r.hours_worked}
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums tenant-soft tenant-text">
                                                +{r.time_bank_plus} h
                                            </span>
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                                +{r.driving_bank_plus} h
                                            </span>
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums">
                                            {formatMoney(r.category === 'tesa' ? r.monthly_salary : r.hourly_rate, r.currency_symbol, confidential)}
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                                            -{formatMoney(r.advances, r.currency_symbol, confidential)}
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums text-rose-600 dark:text-rose-400 font-medium">
                                            -{formatMoney(r.retentions, r.currency_symbol, confidential)}
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums text-[var(--ui-label-secondary)]">
                                            {formatMoney(r.lichidare, r.currency_symbol, confidential)}
                                        </td>
                                        <td className={`px-3 py-3 text-right font-bold tabular-nums ${r.salariu_real < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--ui-label)]'}`}>
                                            {formatMoney(r.salariu_real, r.currency_symbol, confidential)}
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums">
                                            <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                {formatMoney(r.salariu_cu_banca, r.currency_symbol, confidential)}
                                            </div>
                                            <div className="text-[10px] text-[var(--ui-label-tertiary)]">
                                                +{formatMoney(r.plus_banca, r.currency_symbol, confidential)} ipotetic
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-right tabular-nums">
                                            <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                +{formatMoney(r.diferenta_condus, r.currency_symbol, confidential)}
                                            </div>
                                            <div className="text-[10px] text-[var(--ui-label-tertiary)]">ipotetic</div>
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${st.cls}`}>
                                                {st.label}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            <div className="inline-flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    aria-label={`Editează ${r.full_name}`}
                                                    onClick={() => openEdit(r)}
                                                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-[var(--ui-label-secondary)]"
                                                >
                                                    <Edit2 className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label={`Fluturaș PDF ${r.full_name}`}
                                                    onClick={() => onExportPayslips(r.profile_id)}
                                                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-[var(--ui-label-secondary)]"
                                                >
                                                    <FileText className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                )
                            })}
                            {filteredRows.length === 0 && (
                                <tr>
                                    <td colSpan={13} className="px-6 py-10 text-center text-sm text-[var(--ui-label-tertiary)]">
                                        Niciun angajat nu corespunde filtrelor curente.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Edit Employee Monthly Record + Advances / Retentions / Lichidare Modal */}
            {editRow && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setEditRow(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
                        <div className="ui-sheet-header px-6 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <h2 className="text-lg font-bold text-[var(--ui-label)]">{editRow.full_name}</h2>
                                <p className="text-xs text-[var(--ui-label-secondary)]">
                                    Luna {month} · {editRow.category === 'tesa' ? 'TESA - Birou' : 'Personal Teren'}
                                </p>
                            </div>
                            <button type="button" aria-label="Închide" onClick={() => setEditRow(null)} className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1]">
                                <X className="w-5 h-5" aria-hidden="true" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-6">
                            <form onSubmit={handleSaveEdit} className="space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                                    {editRow.category !== 'tesa' ? (
                                        <>
                                            <div>
                                                <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Ore lucrate</label>
                                                <input type="number" step="0.01" value={editForm.hours_worked ?? 0} onChange={(e) => setEditForm({ ...editForm, hours_worked: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Ore condus</label>
                                                <input type="number" step="0.01" value={editForm.driving_hours ?? 0} onChange={(e) => setEditForm({ ...editForm, driving_hours: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Tarif / oră</label>
                                                <input type="number" step="0.01" value={editForm.hourly_rate ?? 0} onChange={(e) => setEditForm({ ...editForm, hourly_rate: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                            </div>
                                        </>
                                    ) : (
                                        <div>
                                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Salariu fix lunar (TESA)</label>
                                            <input type="number" step="0.01" value={editForm.monthly_salary ?? 0} onChange={(e) => setEditForm({ ...editForm, monthly_salary: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                        </div>
                                    )}

                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Monedă</label>
                                        <SearchableSelect
                                            value={editForm.currency || 'EUR'}
                                            onChange={(val) => setEditForm({ ...editForm, currency: val })}
                                            showEmptyOption={false}
                                            options={[
                                                { value: 'EUR', label: 'EUR (€)' },
                                                { value: 'RON', label: 'RON (lei)' },
                                            ]}
                                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Bonus</label>
                                        <input type="number" step="0.01" value={editForm.bonus ?? 0} onChange={(e) => setEditForm({ ...editForm, bonus: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Status plată</label>
                                        <SearchableSelect
                                            value={editForm.payment_status || 'de_calculat'}
                                            onChange={(val) => setEditForm({ ...editForm, payment_status: val })}
                                            showEmptyOption={false}
                                            options={[
                                                { value: 'de_calculat', label: 'De calculat' },
                                                { value: 'calculat', label: 'Calculat' },
                                                { value: 'platit', label: 'Plătit' },
                                            ]}
                                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Observații</label>
                                        <input type="text" value={editForm.notes || ''} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm outline-none" />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Data plății</label>
                                        <input type="date" value={editForm.payment_date || ''} onChange={(e) => setEditForm({ ...editForm, payment_date: e.target.value })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm outline-none" />
                                    </div>
                                </div>

                                <div className="flex justify-end gap-2">
                                    <button type="button" onClick={() => setEditRow(null)} className="ui-btn-secondary">Anulează</button>
                                    <button type="submit" disabled={saving || isLocked} className="ui-btn-primary disabled:opacity-50">Salvează modificările</button>
                                </div>
                            </form>

                            {/* Advances / Retentions / Lichidare sub-section */}
                            <div className="pt-4 border-t border-[var(--ui-separator)] space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-sm font-bold text-[var(--ui-label)]">Avansuri, Rețineri & Lichidări ({editRow.transactions?.length || 0})</h3>
                                    <span className="text-xs font-semibold tabular-nums tenant-text">
                                        Rest de plată: {formatMoney(editRow.rest_de_plata, editRow.currency_symbol, confidential)}
                                    </span>
                                </div>

                                <form onSubmit={handleAddTx} className="flex flex-wrap items-center gap-2">
                                    <SearchableSelect
                                        value={txForm.tx_type}
                                        onChange={(val) => setTxForm({ ...txForm, tx_type: val })}
                                        showEmptyOption={false}
                                        autoWidth={true}
                                        options={[
                                            { value: 'advance', label: 'Avans' },
                                            { value: 'retention', label: 'Reținere' },
                                            { value: 'salary_payment', label: 'Lichidare (Plată salariu)' },
                                        ]}
                                        triggerClassName="!min-h-[36px] !py-1 !bg-[var(--ui-surface-subtle)] !text-xs font-medium"
                                    />
                                    <input type="number" step="0.01" required placeholder="Sumă" value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} className="w-28 h-9 px-3.5 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs tabular-nums outline-none" />
                                    <input type="date" value={txForm.tx_date} onChange={(e) => setTxForm({ ...txForm, tx_date: e.target.value })} className="h-9 px-3.5 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs outline-none" />
                                    <input type="text" placeholder="Notă (ex. Avans salarial)" value={txForm.note} onChange={(e) => setTxForm({ ...txForm, note: e.target.value })} className="flex-1 min-w-[140px] h-9 px-3.5 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs outline-none" />
                                    <button type="submit" disabled={saving || isLocked} className="ui-btn-primary !h-9 text-xs disabled:opacity-50">+ Adaugă</button>
                                </form>

                                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                    {(editRow.transactions || []).map((tx) => (
                                        <div key={tx.id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--ui-surface-subtle)] text-xs">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className={`px-2 py-0.5 rounded-full font-semibold ${tx.tx_type === 'retention' ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : tx.tx_type === 'salary_payment' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}`}>
                                                    {tx.tx_type === 'retention' ? 'Reținere' : tx.tx_type === 'salary_payment' ? 'Lichidare' : 'Avans'}
                                                </span>
                                                <span className="tabular-nums font-bold">{formatMoney(tx.amount, editRow.currency_symbol, confidential)}</span>
                                                <span className="text-[var(--ui-label-tertiary)] tabular-nums">{tx.tx_date}</span>
                                                <span className="truncate text-[var(--ui-label-secondary)]">{tx.note}</span>
                                            </div>
                                            <button
                                                type="button"
                                                aria-label="Șterge tranzacția"
                                                disabled={isLocked}
                                                onClick={() => onDeleteTransaction(tx.id)}
                                                className="p-1.5 rounded-full hover:bg-rose-500/15 text-rose-500 disabled:opacity-40"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Add Profile Modal */}
            {showAddProfile && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setShowAddProfile(false)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
                        <div className="ui-sheet-header px-6 py-4 flex items-center justify-between">
                            <h2 className="text-lg font-bold text-[var(--ui-label)]">Adaugă Profil Salarizare</h2>
                            <button type="button" aria-label="Închide" onClick={() => setShowAddProfile(false)} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1]">
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>
                        <form onSubmit={handleCreateProf} className="p-6 space-y-4">
                            <div>
                                <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Nume complet</label>
                                <input type="text" required value={newProf.full_name} onChange={(e) => setNewProf({ ...newProf, full_name: e.target.value })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm outline-none" />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Categorie</label>
                                    <SearchableSelect
                                        value={newProf.category}
                                        onChange={(val) => setNewProf({ ...newProf, category: val })}
                                        showEmptyOption={false}
                                        options={[
                                            { value: 'teren', label: 'Teren (Tarif orar)' },
                                            { value: 'tesa', label: 'TESA (Salariu fix)' },
                                        ]}
                                        triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Monedă</label>
                                    <SearchableSelect
                                        value={newProf.currency}
                                        onChange={(val) => setNewProf({ ...newProf, currency: val })}
                                        showEmptyOption={false}
                                        options={[
                                            { value: 'EUR', label: 'EUR (€)' },
                                            { value: 'RON', label: 'RON (lei)' },
                                        ]}
                                        triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                    />
                                </div>
                            </div>
                            {newProf.category === 'teren' ? (
                                <div>
                                    <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Tarif orar</label>
                                    <input type="number" step="0.01" value={newProf.hourly_rate} onChange={(e) => setNewProf({ ...newProf, hourly_rate: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Salariu fix lunar</label>
                                    <input type="number" step="0.01" value={newProf.monthly_salary} onChange={(e) => setNewProf({ ...newProf, monthly_salary: Number(e.target.value) })} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none" />
                                </div>
                            )}
                            <div className="flex justify-end gap-2 pt-2">
                                <button type="button" onClick={() => setShowAddProfile(false)} className="ui-btn-secondary">Anulează</button>
                                <button type="submit" disabled={saving} className="ui-btn-primary">Salvează</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    )
}
