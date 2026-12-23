import { useState, useEffect, useRef } from 'react'
import {
    ChevronLeft, ChevronRight, Eye, EyeOff, Upload, RefreshCw,
    Coins, CalendarDays, Briefcase, Zap, ShieldCheck, Clock, BarChart3, History, X
} from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import { formatMonthLabel, shiftMonth } from '../../components/payroll/PayrollHelpers'
import PayrollCentralizatorTab from '../../components/payroll/PayrollCentralizatorTab'
import PayrollMatrixTab from '../../components/payroll/PayrollMatrixTab'
import PayrollInsightsTab from '../../components/payroll/PayrollInsightsTab'

const TABS = [
    { id: 'centralizator', label: 'Toți angajații', icon: Coins },
    { id: 'matrix', label: 'Pontaj zilnic', icon: CalendarDays },
    { id: 'tesa', label: 'TESA', icon: Briefcase },
    { id: 'rapid', label: 'Pontaj rapid', icon: Zap },
    { id: 'verify', label: 'Verifică luna', icon: ShieldCheck },
    { id: 'timebank', label: 'Bancă de timp', icon: Clock },
    { id: 'annual', label: 'Rapoarte anuale', icon: BarChart3 },
    { id: 'history', label: 'Istoric', icon: History },
]

export default function PayrollPage() {
    const showToast = useUIStore((s) => s.showToast)
    const showDialog = useUIStore((s) => s.showDialog)

    const [activeTab, setActiveTab] = useState('centralizator')
    const [month, setMonth] = useState('2026-11')
    const [limitMode, setLimitMode] = useState('normal_207')
    const [confidential, setConfidential] = useState(false)
    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(true)
    const [syncing, setSyncing] = useState(false)

    // Backup JSON Upload & Dry-Run Preview
    const importInputRef = useRef(null)
    const [importFile, setImportFile] = useState(null)
    const [importPreview, setImportPreview] = useState(null)
    const [importing, setImporting] = useState(false)

    // Copy Month modal
    const [showCopyModal, setShowCopyModal] = useState(false)
    const [copySourceMonth, setCopySourceMonth] = useState('2026-10')

    const fetchOverview = async (targetMonth = month, targetLimit = limitMode, signal = undefined) => {
        setLoading(true)
        try {
            const res = await api.get('/admin/payroll/overview', {
                signal,
                params: { month: targetMonth, limit_mode: targetLimit },
            })
            setData(res.data)
        } catch (err) {
            if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return
            showToast(err.response?.data?.detail || 'Eroare la încărcarea salarizării', 'error')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        const controller = new AbortController()
        fetchOverview(month, limitMode, controller.signal)
        return () => controller.abort()
    }, [month, limitMode])

    const handleSyncTimesheets = async (overwriteManual = false) => {
        const overwrite = overwriteManual === true
        setSyncing(true)
        try {
            const res = await api.post('/admin/payroll/sync-timesheets', null, {
                params: { month, overwrite_manual: overwrite },
            })
            showToast(`Sincronizat din Pontaj Digital: ${res.data.synced_profiles} angajați, ${res.data.synced_days} zile`, 'success')
            await fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la sincronizare', 'error')
        } finally {
            setSyncing(false)
        }
    }

    const handleExportExcel = async () => {
        try {
            const res = await api.get('/admin/payroll/export/excel', {
                params: { month, limit_mode: limitMode },
                responseType: 'blob',
            })
            const url = window.URL.createObjectURL(new Blob([res.data]))
            const a = document.createElement('a')
            a.href = url
            a.setAttribute('download', `IGS_SALARIZARE_${month}.xlsx`)
            document.body.appendChild(a)
            a.click()
            a.remove()
            window.URL.revokeObjectURL(url)
        } catch (err) {
            showToast('Eroare la export Excel', 'error')
        }
    }

    const handleExportPayslips = async (profileId = null) => {
        try {
            const res = await api.get('/admin/payroll/payslips/pdf', {
                params: { month, limit_mode: limitMode, profile_id: profileId || undefined },
                responseType: 'blob',
            })
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
            const a = document.createElement('a')
            a.href = url
            a.setAttribute('download', profileId ? `Fluturas_${month}.pdf` : `Fluturasi_${month}.pdf`)
            document.body.appendChild(a)
            a.click()
            a.remove()
            window.URL.revokeObjectURL(url)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la generare PDF', 'error')
        }
    }

    const handleToggleLock = () => {
        const nextLocked = !data?.is_locked
        showDialog({
            type: nextLocked ? 'warning' : 'info',
            title: nextLocked ? `Închide luna ${month}?` : `Redeschide luna ${month}?`,
            message: nextLocked
                ? 'Odată închisă, luna nu mai permite editări accidentale până la redeschidere.'
                : 'Luna va putea fi editată din nou.',
            confirmText: nextLocked ? 'Închide luna' : 'Redeschide luna',
            onConfirm: async () => {
                try {
                    await api.post(`/admin/payroll/months/${month}/lock`, { locked: nextLocked })
                    showToast(nextLocked ? 'Luna a fost închisă' : 'Luna a fost redeschisă', 'success')
                    fetchOverview()
                } catch (err) {
                    showToast(err.response?.data?.detail || 'Eroare', 'error')
                }
            },
        })
    }

    const handleUpdateRecord = async (profileId, body) => {
        try {
            await api.put(`/admin/payroll/records/${profileId}/${month}`, body)
            showToast('Modificare salvată', 'success')
            await fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvare', 'error')
        }
    }

    const handleAddTransaction = async (body) => {
        try {
            await api.post('/admin/payroll/transactions', body)
            showToast('Tranzacție adăugată', 'success')
            await fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare', 'error')
        }
    }

    const handleDeleteTransaction = async (txId) => {
        try {
            await api.delete(`/admin/payroll/transactions/${txId}`)
            showToast('Tranzacție ștearsă', 'success')
            await fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la ștergere', 'error')
        }
    }

    const handleCreateProfile = async (body) => {
        try {
            await api.post('/admin/payroll/profiles', body)
            showToast('Profil creat', 'success')
            await fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la creare', 'error')
        }
    }

    const handleBackupSelected = async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        setImportFile(file)
        setImporting(true)
        try {
            const fd = new FormData()
            fd.append('file', file)
            const res = await api.post('/admin/payroll/import-backup?dry_run=true', fd)
            setImportPreview(res.data)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Fișier JSON invalid', 'error')
            setImportFile(null)
        } finally {
            setImporting(false)
            if (importInputRef.current) importInputRef.current.value = ''
        }
    }

    const handleConfirmImport = async () => {
        if (!importFile) return
        setImporting(true)
        try {
            const fd = new FormData()
            fd.append('file', importFile)
            const res = await api.post('/admin/payroll/import-backup?dry_run=false', fd)
            showToast(
                `Import complet: ${res.data.records_upserted} fișe, ${res.data.transactions_created} tranzacții, ${res.data.daily_entries_upserted} zile`,
                'success'
            )
            setImportPreview(null)
            setImportFile(null)
            fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la import', 'error')
        } finally {
            setImporting(false)
        }
    }

    const handleConfirmCopyMonth = async (e) => {
        e.preventDefault()
        try {
            const res = await api.post('/admin/payroll/copy-month', {
                source_month: copySourceMonth,
                target_month: month,
            })
            showToast(`Copiate ${res.data.copied} tarife din ${copySourceMonth}`, 'success')
            setShowCopyModal(false)
            fetchOverview()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la copiere', 'error')
        }
    }

    return (
        <div className="w-full space-y-5">
            {/* Page Header & Month Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                            Salarizare & Pontaj
                        </h1>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                            <span>{formatMonthLabel(month)}</span>
                            <span>·</span>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${data?.is_locked ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'}`}>
                                {data?.is_locked ? 'Lună închisă' : 'Lună deschisă'}
                            </span>
                        </p>
                    </div>

                    {/* Month Stepper */}
                    <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--ui-surface)] border border-[var(--ui-separator-strong)] shadow-sm">
                        <button
                            type="button"
                            aria-label="Luna anterioară"
                            onClick={() => setMonth((m) => shiftMonth(m, -1))}
                            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                        >
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <input
                            type="month"
                            aria-label="Selectează luna"
                            value={month}
                            onChange={(e) => e.target.value && setMonth(e.target.value)}
                            className="bg-transparent text-xs font-bold tabular-nums px-2 outline-none text-[var(--ui-label)]"
                        />
                        <button
                            type="button"
                            aria-label="Luna următoare"
                            onClick={() => setMonth((m) => shiftMonth(m, 1))}
                            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                        >
                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* Global Header Actions */}
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setConfidential((c) => !c)}
                        className={`ui-btn-secondary ${confidential ? 'tenant-soft tenant-text' : ''}`}
                    >
                        {confidential ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                        {confidential ? 'Mod confidențial: PORNIT' : 'Mod confidențial'}
                    </button>

                    <button
                        type="button"
                        disabled={syncing || data?.is_locked}
                        onClick={() => handleSyncTimesheets(false)}
                        className="ui-btn-secondary disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                        Sincronizează Pontaj Digital
                    </button>

                    <input ref={importInputRef} type="file" accept=".json" onChange={handleBackupSelected} className="hidden" />
                    <button type="button" onClick={() => importInputRef.current?.click()} disabled={importing} className="ui-btn-secondary">
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        Import Backup JSON
                    </button>
                </div>
            </div>

            {/* Sub-Navigation Pills */}
            <div className="max-w-full overflow-x-auto hide-scrollbar pb-1">
                <div className="ui-segmented" role="tablist" aria-label="Secțiuni Salarizare și Pontaj">
                    {TABS.map((tab) => {
                        const Icon = tab.icon
                        const active = activeTab === tab.id
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                onClick={() => setActiveTab(tab.id)}
                                className={`ui-segment !px-2.5 ${active ? 'ui-segment-active' : ''}`}
                            >
                                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                                {tab.label}
                                {tab.id === 'verify' && (data?.kpis?.warnings_count || 0) > 0 && (
                                    <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums">
                                        {data.kpis.warnings_count}
                                    </span>
                                )}
                            </button>
                        )
                    })}
                </div>
            </div>

            {/* Tab Body */}
            {loading && !data ? (
                <div className="py-16 text-center text-sm text-[var(--ui-label-tertiary)]">Se încarcă datele de salarizare...</div>
            ) : (activeTab === 'centralizator' || activeTab === 'verify') ? (
                <PayrollCentralizatorTab
                    data={data}
                    month={month}
                    limitMode={limitMode}
                    onLimitModeChange={setLimitMode}
                    confidential={confidential}
                    onRefresh={() => fetchOverview()}
                    onExportExcel={handleExportExcel}
                    onExportPayslips={handleExportPayslips}
                    onCopyMonth={() => {
                        setCopySourceMonth(shiftMonth(month, -1))
                        setShowCopyModal(true)
                    }}
                    onToggleLock={handleToggleLock}
                    onUpdateRecord={handleUpdateRecord}
                    onAddTransaction={handleAddTransaction}
                    onDeleteTransaction={handleDeleteTransaction}
                    onCreateProfile={handleCreateProfile}
                    showOnlyWarnings={activeTab === 'verify'}
                />
            ) : (activeTab === 'matrix' || activeTab === 'tesa' || activeTab === 'rapid') ? (
                <PayrollMatrixTab
                    month={month}
                    mode={activeTab}
                    payrollData={data}
                    confidential={confidential}
                    onRefreshPayroll={() => fetchOverview()}
                    onSyncTimesheets={handleSyncTimesheets}
                    onExportPayslips={handleExportPayslips}
                />
            ) : (
                <PayrollInsightsTab
                    mode={activeTab}
                    month={month}
                    confidential={confidential}
                    onSelectMonth={(m) => {
                        setMonth(m)
                        setActiveTab('centralizator')
                    }}
                />
            )}

            {/* Dry-Run Backup Import Preview Modal */}
            {importPreview && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setImportPreview(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-lg overflow-hidden" onClick={(e) => e.stopPropagation()}>
                        <div className="ui-sheet-header px-6 py-4 flex items-center justify-between">
                            <h2 className="text-lg font-bold">Previzualizare Import JSON (Fără suprapuneri)</h2>
                            <button type="button" aria-label="Închide" onClick={() => setImportPreview(null)} className="w-8 h-8 rounded-full flex items-center justify-center">
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>
                        <div className="p-6 space-y-3 text-sm">
                            <p className="text-[var(--ui-label-secondary)]">
                                Elementele existente în baza de date nu sunt dublate; se completează doar informațiile lipsă.
                            </p>
                            <div className="ui-inset-card p-4 space-y-1.5 text-xs tabular-nums">
                                <div>Șantiere potrivite existent: <strong>{importPreview.sites_matched?.length || 0}</strong> | Noi: <strong>{importPreview.sites_created?.length || 0}</strong></div>
                                <div>Muncitori existenți îmbogățiți: <strong>{importPreview.users_matched_enriched?.length || 0}</strong> | TESA admin: <strong>{importPreview.admins_matched_tesa?.length || 0}</strong></div>
                                <div>Angajați activi noi de adăugat: <strong>{importPreview.active_users_created?.length || 0}</strong></div>
                                <div>Fișe lunare: <strong>{importPreview.records_upserted}</strong> | Tranzacții: <strong>{importPreview.transactions_created}</strong> | Zile matrice: <strong>{importPreview.daily_entries_upserted}</strong></div>
                            </div>
                            <div className="flex justify-end gap-2 pt-2">
                                <button type="button" onClick={() => setImportPreview(null)} className="ui-btn-secondary">Anulează</button>
                                <button type="button" disabled={importing} onClick={handleConfirmImport} className="ui-btn-primary">
                                    {importing ? 'Se importă...' : 'Confirmă Importul'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Copy Month Modal */}
            {showCopyModal && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setShowCopyModal(false)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-sm p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
                        <h3 className="text-base font-bold">Copiază tarife & salarii în {month}</h3>
                        <form onSubmit={handleConfirmCopyMonth} className="space-y-4">
                            <div>
                                <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Din luna sursă</label>
                                <input type="month" required value={copySourceMonth} onChange={(e) => setCopySourceMonth(e.target.value)} className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm outline-none" />
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={() => setShowCopyModal(false)} className="ui-btn-secondary">Anulează</button>
                                <button type="submit" className="ui-btn-primary">Copiază tarife</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    )
}
