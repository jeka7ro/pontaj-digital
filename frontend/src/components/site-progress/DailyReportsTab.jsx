import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download, Edit2, Eye, MapPin, Plus, RefreshCw, Search, Sparkles, Trash2, Users, X } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import SearchableSelect from '../SearchableSelect'

function fmtRoDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '—'
    const [y, m, d] = iso.slice(0, 10).split('-')
    return `${d}.${m}.${y}`
}

export default function DailyReportsTab({
    config,
    reports,
    loading,
    authorizedEditors = [],
    currentAdmin = null,
    onRefresh,
    onDownloadPdf,
    onPreviewPdf,
}) {
    const showToast = useUIStore((s) => s.showToast)
    const showDialog = useUIStore((s) => s.showDialog)

    const [search, setSearch] = useState('')
    const [statusFilter, setStatusFilter] = useState('all')

    // Modal state
    const [modalOpen, setModalOpen] = useState(false)
    const [editingId, setEditingId] = useState(null)
    const [loadingDetail, setLoadingDetail] = useState(false)
    const [saving, setSaving] = useState(false)
    const [prefill, setPrefill] = useState({ previous_by_item: {}, pontaj_workers_count: 0 })
    const [weatherMeta, setWeatherMeta] = useState(null)
    const [fetchingWeather, setFetchingWeather] = useState(false)
    const tempManualRef = useRef(false)

    const [form, setForm] = useState({
        date: new Date().toISOString().slice(0, 10),
        work_from: '07:30',
        work_to: '16:30',
        temperature: '',
        completed_by: '',
        status: 'final',
        work_description: '',
        extra_works: '',
        staff_counts: {},
        machine_counts: {},
        daily_values: {},
    })

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape' && modalOpen) setModalOpen(false)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [modalOpen])

    const filteredReports = useMemo(() => {
        const q = search.trim().toLowerCase()
        return (reports || []).filter((r) => {
            if (statusFilter !== 'all' && r.status !== statusFilter) return false
            if (q) {
                const hay = `${fmtRoDate(r.date)} ${r.completed_by || ''} ${r.work_description || ''}`.toLowerCase()
                if (!hay.includes(q)) return false
            }
            return true
        })
    }, [reports, search, statusFilter])

    const editorOptions = useMemo(() => {
        const list = (authorizedEditors || []).map((ed) => ({
            value: ed.full_name,
            label: ed.full_name,
            subLabel: ed.email ? `Super Admin · ${ed.email}` : 'Super Admin',
        }))
        const currentVal = (form.completed_by || '').trim()
        if (editingId && currentVal && !list.some((o) => o.value === currentVal)) {
            list.push({
                value: currentVal,
                label: `${currentVal} (istoric — fără acces curent)`,
                subLabel: 'Importat din raport vechi',
            })
        }
        return list
    }, [authorizedEditors, editingId, form.completed_by])

    const defaultCompletedBy = useMemo(() => {
        const names = new Set((authorizedEditors || []).map((e) => e.full_name))
        if (config?.default_completed_by && names.has(config.default_completed_by)) {
            return config.default_completed_by
        }
        if (currentAdmin?.full_name && names.has(currentAdmin.full_name)) {
            return currentAdmin.full_name
        }
        return authorizedEditors[0]?.full_name || currentAdmin?.full_name || ''
    }, [authorizedEditors, config?.default_completed_by, currentAdmin?.full_name])

    const fetchPrefill = async (dateStr, { applyWeather = true } = {}) => {
        if (!config?.id || !dateStr) return
        setFetchingWeather(true)
        try {
            const res = await api.get('/admin/site-progress/reports/prefill', {
                params: { config_id: config.id, date: dateStr },
            })
            const data = res.data || { previous_by_item: {}, pontaj_workers_count: 0 }
            setPrefill(data)
            const w = data.weather || null
            setWeatherMeta(w)
            if (applyWeather && !tempManualRef.current && w?.temperature) {
                setForm((p) => ({ ...p, temperature: String(w.temperature) }))
            }
        } catch {
            // Silently ignore transient prefill lookup failures
        } finally {
            setFetchingWeather(false)
        }
    }

    const refreshWeatherFromGps = async () => {
        if (!config?.id || !form.date || fetchingWeather) return
        setFetchingWeather(true)
        try {
            const res = await api.get('/admin/site-progress/weather', {
                params: { config_id: config.id, date: form.date, refresh: true },
            })
            const w = res.data || {}
            setWeatherMeta(w)
            if (w.temperature) {
                tempManualRef.current = false
                setForm((p) => ({ ...p, temperature: String(w.temperature) }))
                showToast(`Temperatură preluată din GPS: ${w.temperature}°C (${w.location_label || config.site_name})`, 'success')
            } else {
                showToast('Nu s-au găsit date meteo pentru coordonatele acestui șantier/dată.', 'warning')
            }
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la preluarea temperaturii GPS', 'error')
        } finally {
            setFetchingWeather(false)
        }
    }

    const openCreateModal = async () => {
        if (!config?.id) return
        const today = new Date().toISOString().slice(0, 10)
        tempManualRef.current = false
        setWeatherMeta(null)
        setEditingId(null)
        setForm({
            date: today,
            work_from: '07:30',
            work_to: '16:30',
            temperature: '',
            completed_by: defaultCompletedBy,
            status: 'final',
            work_description: '',
            extra_works: '',
            staff_counts: {},
            machine_counts: {},
            daily_values: {},
        })
        setModalOpen(true)
        await fetchPrefill(today, { applyWeather: true })
    }

    const openEditModal = async (reportId) => {
        setEditingId(reportId)
        setWeatherMeta(null)
        setModalOpen(true)
        setLoadingDetail(true)
        try {
            const res = await api.get(`/admin/site-progress/reports/${reportId}`)
            const d = res.data
            const hasSavedTemp = Boolean((d.temperature || '').trim())
            tempManualRef.current = hasSavedTemp
            setForm({
                date: d.date,
                work_from: d.work_from || '07:30',
                work_to: d.work_to || '16:30',
                temperature: d.temperature || '',
                completed_by: d.completed_by || '',
                status: d.status || 'final',
                work_description: d.work_description || '',
                extra_works: d.extra_works || '',
                staff_counts: d.staff_counts || {},
                machine_counts: d.machine_counts || {},
                daily_values: d.daily_values || {},
            })
            await fetchPrefill(d.date, { applyWeather: !hasSavedTemp })
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la deschiderea raportului', 'error')
            setModalOpen(false)
        } finally {
            setLoadingDetail(false)
        }
    }

    const handleDateChange = async (newDate) => {
        setForm((p) => ({ ...p, date: newDate }))
        await fetchPrefill(newDate, { applyWeather: !tempManualRef.current })
    }

    const applyPontajHeadcount = () => {
        const workersCount = Number(prefill?.pontaj_workers_count || 0)
        if (!workersCount) return
        const staffDefs = config?.staff_defs || []
        // Prefer 'Muncitori' / 'Workers' slot if present, else last staff role
        const target =
            staffDefs.find((s) => /muncitor|worker|montator/i.test(s.name)) ||
            staffDefs[staffDefs.length - 1]
        if (!target) {
            showToast('Configurează cel puțin un rol de personal în șablonul șantierului.', 'warning')
            return
        }
        setForm((p) => ({
            ...p,
            staff_counts: {
                ...(p.staff_counts || {}),
                [target.id]: workersCount,
            },
        }))
        showToast(`Preluat ${workersCount} muncitori din Pontaj Digital în "${target.name}"`, 'success')
    }

    const handleSave = async (e) => {
        e.preventDefault()
        if (!config?.id) return
        setSaving(true)
        try {
            const payload = { ...form, config_id: config.id }
            if (editingId) {
                await api.put(`/admin/site-progress/reports/${editingId}`, payload)
                showToast('Daily Report actualizat', 'success')
            } else {
                await api.post('/admin/site-progress/reports', payload)
                showToast('Daily Report creat', 'success')
            }
            setModalOpen(false)
            onRefresh()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvarea raportului', 'error')
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = (rep) => {
        showDialog({
            type: 'confirm',
            title: 'Ștergi raportul zilnic?',
            message: `Raportul din ${fmtRoDate(rep.date)} pentru ${config?.site_name} va fi șters definitiv.`,
            confirmText: 'Șterge',
            cancelText: 'Anulează',
            onConfirm: async () => {
                try {
                    await api.delete(`/admin/site-progress/reports/${rep.id}`)
                    showToast('Raport șters', 'success')
                    onRefresh()
                } catch (err) {
                    showToast(err.response?.data?.detail || 'Eroare la ștergere', 'error')
                }
            },
        })
    }

    const staffDefs = config?.staff_defs || []
    const machineDefs = config?.machine_defs || []
    const categories = config?.categories_json || []
    const totalStaffEntered = Object.values(form.staff_counts || {}).reduce((acc, v) => acc + Number(v || 0), 0)

    return (
        <div className="space-y-4">
            {/* Toolbar Card */}
            <div className="ui-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                    <div className="relative flex-1 min-w-[200px] max-w-xs">
                        <Search className="w-4 h-4 text-[var(--ui-label-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Caută dată, autor, lucrări..."
                            aria-label="Caută rapoarte zilnice"
                            className="w-full h-10 pl-10 pr-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none focus:ring-2 focus:ring-[var(--tenant-accent)]"
                        />
                    </div>

                    <SearchableSelect
                        value={statusFilter}
                        onChange={(val) => setStatusFilter(val)}
                        showEmptyOption={false}
                        autoWidth={true}
                        options={[
                            { value: 'all', label: `Toate (${reports?.length || 0})` },
                            { value: 'final', label: 'Finalizate' },
                            { value: 'draft', label: 'Ciorne' },
                        ]}
                        triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                    />
                </div>

                <button
                    type="button"
                    onClick={openCreateModal}
                    className="ui-btn-primary !rounded-full !px-5 shrink-0"
                >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Raport nou
                </button>
            </div>

            {/* Table Card */}
            <div className="ui-card overflow-hidden">
                {loading && !reports?.length ? (
                    <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">Se încarcă rapoartele...</div>
                ) : filteredReports.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">
                        Nu există Daily Reports pentru selecția curentă.
                    </div>
                ) : (
                    <div className="overflow-x-auto" tabIndex={0}>
                        <table className="apple-table w-full text-left border-collapse">
                            <thead>
                                <tr>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Data</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Program</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Angajați</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Utilaje</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Status</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Completat de / Modificat</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Acțiuni</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredReports.map((r) => (
                                    <tr key={r.id}>
                                        <td className="px-4 py-3 text-sm font-semibold tabular-nums text-[var(--ui-label)] whitespace-nowrap">
                                            {fmtRoDate(r.date)}
                                        </td>
                                        <td className="px-4 py-3 text-xs tabular-nums text-[var(--ui-label-secondary)] whitespace-nowrap">
                                            {r.work_from} – {r.work_to}
                                            {r.temperature ? ` • ${r.temperature}°C` : ''}
                                        </td>
                                        <td className="px-4 py-3 text-sm font-semibold tabular-nums text-right text-[var(--ui-label)]">
                                            {r.staff_total}
                                        </td>
                                        <td className="px-4 py-3 text-sm tabular-nums text-right text-[var(--ui-label-secondary)]">
                                            {r.machines_total}
                                        </td>
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            <span className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-full ${
                                                r.status === 'final'
                                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                                    : 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
                                            }`}>
                                                {r.status === 'final' ? 'Finalizat' : 'Ciornă'}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-xs text-[var(--ui-label-secondary)] max-w-[260px]">
                                            <div className="truncate font-medium text-[var(--ui-label)]">
                                                {r.completed_by || r.updated_by_email || r.created_by_email || '—'}
                                            </div>
                                            {r.work_description && (
                                                <div className="truncate text-[11px] text-[var(--ui-label-tertiary)] mt-0.5">
                                                    {r.work_description}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap">
                                            <div className="inline-flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(r.id)}
                                                    aria-label={`Editează raport ${r.date}`}
                                                    title="Editează"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0"
                                                >
                                                    <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onPreviewPdf(`/admin/site-progress/reports/${r.id}/pdf`, `Daily_Report_${config?.site_name}_${r.date}.pdf`)}
                                                    aria-label={`Previzualizează PDF ${r.date}`}
                                                    title="Previzualizează PDF"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0"
                                                >
                                                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onDownloadPdf(`/admin/site-progress/reports/${r.id}/pdf`, `Daily_Report_${config?.site_name}_${r.date}.pdf`)}
                                                    aria-label={`Descarcă PDF ${r.date}`}
                                                    title="Descarcă PDF"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0"
                                                >
                                                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(r)}
                                                    aria-label={`Șterge raport ${r.date}`}
                                                    title="Șterge"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0 !text-red-600 dark:!text-red-400 hover:!bg-red-500/10"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Create / Edit Daily Report Sheet */}
            {modalOpen && (
                <div
                    className="ui-sheet-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overscroll-contain"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setModalOpen(false)
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="daily-modal-title"
                        className="ui-sheet w-full max-w-4xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden"
                    >
                        <div className="ui-sheet-header px-5 py-4 flex items-center justify-between gap-3 shrink-0">
                            <div className="min-w-0">
                                <h2 id="daily-modal-title" className="text-base font-bold text-[var(--ui-label)] truncate">
                                    {editingId ? `Editează Daily Report · ${config?.site_name}` : `Raport zilnic nou · ${config?.site_name}`}
                                </h2>
                                <p className="text-xs text-[var(--ui-label-secondary)] truncate">
                                    Total personal introdus: <strong className="tabular-nums">{totalStaffEntered}</strong>
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                aria-label="Închide fereastra"
                                className="w-9 h-9 rounded-full ui-btn-secondary flex items-center justify-center shrink-0"
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>

                        {loadingDetail ? (
                            <div className="p-10 text-center text-sm text-[var(--ui-label-secondary)]">Se încarcă detaliile raportului...</div>
                        ) : (
                            <form onSubmit={handleSave} className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
                                {/* Hybrid Pontaj Prefill & Copy Previous Structure */}
                                {!editingId && prefill?.last_report && (
                                    <div className="ui-inset-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <Copy className="w-4 h-4 tenant-text shrink-0" aria-hidden="true" />
                                            <span className="text-xs text-[var(--ui-label)]">
                                                Preia programul, calificările și utilajele din ultimul raport ({fmtRoDate(prefill.last_report.date)}).
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const lr = prefill.last_report
                                                const authorizedNames = new Set((authorizedEditors || []).map((e) => e.full_name))
                                                setForm((p) => ({
                                                    ...p,
                                                    work_from: lr.work_from || p.work_from,
                                                    work_to: lr.work_to || p.work_to,
                                                    completed_by: authorizedNames.has(lr.completed_by) ? lr.completed_by : p.completed_by,
                                                    staff_counts: { ...(lr.staff_counts || {}) },
                                                    machine_counts: { ...(lr.machine_counts || {}) },
                                                }))
                                                showToast(`Preluat echipa & utilajele din ${fmtRoDate(lr.date)}`, 'success')
                                            }}
                                            className="ui-btn-secondary !h-8 !px-3.5 !rounded-full text-xs font-semibold shrink-0"
                                        >
                                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                            Preia din ultimul raport
                                        </button>
                                    </div>
                                )}

                                {Number(prefill?.pontaj_workers_count || 0) > 0 && (
                                    <div className="ui-inset-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <Sparkles className="w-4 h-4 tenant-text shrink-0" aria-hidden="true" />
                                            <span className="text-xs text-[var(--ui-label)]">
                                                Pontaj Digital are <strong className="tabular-nums">{prefill.pontaj_workers_count}</strong> angajați pontați pe {fmtRoDate(form.date)} la acest șantier.
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={applyPontajHeadcount}
                                            className="ui-btn-secondary !h-8 !px-3.5 !rounded-full text-xs font-semibold shrink-0"
                                        >
                                            <Users className="w-3.5 h-3.5" aria-hidden="true" />
                                            Preia prezența
                                        </button>
                                    </div>
                                )}

                                {/* Top Meta Grid */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                                    <div>
                                        <label htmlFor="dr-date" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Data</label>
                                        <input
                                            id="dr-date"
                                            type="date"
                                            required
                                            value={form.date}
                                            onChange={(e) => handleDateChange(e.target.value)}
                                            disabled={Boolean(editingId)}
                                            className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label htmlFor="dr-from" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">De la</label>
                                            <input
                                                id="dr-from"
                                                type="text"
                                                value={form.work_from}
                                                onChange={(e) => setForm((p) => ({ ...p, work_from: e.target.value }))}
                                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="dr-to" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Până la</label>
                                            <input
                                                id="dr-to"
                                                type="text"
                                                value={form.work_to}
                                                onChange={(e) => setForm((p) => ({ ...p, work_to: e.target.value }))}
                                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between gap-2 mb-1">
                                            <label htmlFor="dr-temp" className="block text-xs font-medium text-[var(--ui-label-secondary)]">Temperatură (°C)</label>
                                            <button
                                                type="button"
                                                onClick={refreshWeatherFromGps}
                                                disabled={fetchingWeather}
                                                title="Preia temperatura automat din coordonatele GPS ale șantierului"
                                                className="inline-flex items-center gap-1 h-5 px-2 rounded-full text-[10px] font-semibold tenant-text bg-[var(--ui-surface-subtle)] border border-[var(--ui-separator)] hover:bg-[var(--ui-surface)] disabled:opacity-60 transition"
                                            >
                                                <RefreshCw className={`w-2.5 h-2.5 ${fetchingWeather ? 'animate-spin' : ''}`} aria-hidden="true" />
                                                GPS
                                            </button>
                                        </div>
                                        <input
                                            id="dr-temp"
                                            type="text"
                                            value={form.temperature}
                                            onChange={(e) => {
                                                tempManualRef.current = true
                                                setForm((p) => ({ ...p, temperature: e.target.value }))
                                            }}
                                            placeholder={fetchingWeather ? 'Se preia GPS...' : 'ex: 14'}
                                            className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                                        />
                                        {weatherMeta?.latitude != null && (
                                            <p className="mt-1 flex items-center gap-1 text-[10px] text-[var(--ui-label-secondary)] truncate tabular-nums">
                                                <MapPin className="w-2.5 h-2.5 shrink-0 tenant-text" aria-hidden="true" />
                                                <span className="truncate">
                                                    {weatherMeta.location_label} ({Number(weatherMeta.latitude).toFixed(2)}, {Number(weatherMeta.longitude).toFixed(2)})
                                                    {weatherMeta.temperature_exact != null ? ` · ${weatherMeta.temperature_exact}°C` : ''}
                                                </span>
                                            </p>
                                        )}
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label htmlFor="dr-by" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">
                                            Completat de <span className="text-[10px] text-[var(--ui-label-tertiary)] font-normal">(Super Admin)</span>
                                        </label>
                                        <SearchableSelect
                                            id="dr-by"
                                            value={form.completed_by}
                                            onChange={(val) => setForm((p) => ({ ...p, completed_by: val }))}
                                            options={editorOptions}
                                            showEmptyOption={false}
                                            placeholder="— Alege Super Admin —"
                                            searchPlaceholder="Caută persoană autorizată..."
                                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="dr-status" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Status</label>
                                        <SearchableSelect
                                            id="dr-status"
                                            value={form.status}
                                            onChange={(val) => setForm((p) => ({ ...p, status: val }))}
                                            showEmptyOption={false}
                                            options={[
                                                { value: 'final', label: 'Finalizat' },
                                                { value: 'draft', label: 'Ciornă' },
                                            ]}
                                            triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                                        />
                                    </div>
                                </div>

                                {/* Staff & Machines Counts */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="ui-inset-card p-3.5 space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">
                                            Spend on qualifications ({totalStaffEntered})
                                        </h3>
                                        <div className="grid grid-cols-2 gap-2.5">
                                            {staffDefs.map((sd) => (
                                                <div key={sd.id}>
                                                    <label className="block text-[11px] text-[var(--ui-label-secondary)] mb-1 truncate">{sd.name}</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        value={form.staff_counts?.[sd.id] ?? ''}
                                                        onChange={(e) =>
                                                            setForm((p) => ({
                                                                ...p,
                                                                staff_counts: { ...(p.staff_counts || {}), [sd.id]: Number(e.target.value || 0) },
                                                            }))
                                                        }
                                                        className="w-full h-9 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="ui-inset-card p-3.5 space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">
                                            Information of Machines
                                        </h3>
                                        <div className="grid grid-cols-2 gap-2.5">
                                            {machineDefs.map((md) => (
                                                <div key={md.id}>
                                                    <label className="block text-[11px] text-[var(--ui-label-secondary)] mb-1 truncate">{md.name}</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        value={form.machine_counts?.[md.id] ?? ''}
                                                        onChange={(e) =>
                                                            setForm((p) => ({
                                                                ...p,
                                                                machine_counts: { ...(p.machine_counts || {}), [md.id]: Number(e.target.value || 0) },
                                                            }))
                                                        }
                                                        className="w-full h-9 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {/* Description & Extra Works */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                    <div>
                                        <label htmlFor="dr-desc" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Description of the daily work</label>
                                        <textarea
                                            id="dr-desc"
                                            rows={3}
                                            value={form.work_description}
                                            onChange={(e) => setForm((p) => ({ ...p, work_description: e.target.value }))}
                                            className="w-full px-3.5 py-2.5 rounded-2xl border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="dr-extra" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Extra works / Note</label>
                                        <textarea
                                            id="dr-extra"
                                            rows={3}
                                            value={form.extra_works}
                                            onChange={(e) => setForm((p) => ({ ...p, extra_works: e.target.value }))}
                                            className="w-full px-3.5 py-2.5 rounded-2xl border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                                        />
                                    </div>
                                </div>

                                {/* Quantities Matrix by Category */}
                                {categories.length > 0 && (
                                    <div className="space-y-3">
                                        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">
                                            Progress of Construction (Cantități zilnice &amp; cumulativ automat)
                                        </h3>
                                        <div className="ui-card overflow-hidden">
                                            <div className="overflow-x-auto" tabIndex={0}>
                                                <table className="apple-table w-full text-left border-collapse">
                                                    <thead>
                                                        <tr>
                                                            <th scope="col" className="px-3 py-2 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)]">Lucrare</th>
                                                            <th scope="col" className="px-3 py-2 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Planificat</th>
                                                            <th scope="col" className="px-3 py-2 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Azi (Daily)</th>
                                                            <th scope="col" className="px-3 py-2 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Anterior</th>
                                                            <th scope="col" className="px-3 py-2 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Total</th>
                                                            <th scope="col" className="px-3 py-2 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">%</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {categories.map((cat) => (
                                                            <Fragment key={`cat-frag-${cat.id}`}>
                                                                <tr key={`cat-${cat.id}`} className="bg-black/[0.03] dark:bg-white/[0.04]">
                                                                    <td colSpan={6} className="px-3 py-1.5 text-xs font-bold text-[var(--ui-label)]">
                                                                        {cat.name}
                                                                    </td>
                                                                </tr>
                                                                {(cat.items || []).map((it) => {
                                                                    const planned = Number(it.planned || 0)
                                                                    const prev = Number(prefill?.previous_by_item?.[it.id] || 0)
                                                                    const daily = Number(form.daily_values?.[it.id] || 0)
                                                                    const total = prev + daily
                                                                    const pct = planned > 0 ? ((total / planned) * 100).toFixed(1) : '0.0'
                                                                    return (
                                                                        <tr key={it.id}>
                                                                            <td className="px-3 py-2 text-xs font-medium text-[var(--ui-label)]">
                                                                                {it.name} <span className="text-[var(--ui-label-tertiary)]">({it.unit})</span>
                                                                            </td>
                                                                            <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                                                {planned}
                                                                            </td>
                                                                            <td className="px-3 py-1.5 text-right w-28">
                                                                                <input
                                                                                    type="number"
                                                                                    step="any"
                                                                                    aria-label={`Cantitate azi pentru ${it.name}`}
                                                                                    value={form.daily_values?.[it.id] ?? ''}
                                                                                    onChange={(e) => {
                                                                                        const val = e.target.value
                                                                                        setForm((p) => {
                                                                                            const next = { ...(p.daily_values || {}) }
                                                                                            if (val === '') delete next[it.id]
                                                                                            else next[it.id] = Number(val)
                                                                                            return { ...p, daily_values: next }
                                                                                        })
                                                                                    }}
                                                                                    className="w-24 h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs text-right tabular-nums text-[var(--ui-label)] outline-none"
                                                                                />
                                                                            </td>
                                                                            <td className="px-3 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">
                                                                                {prev}
                                                                            </td>
                                                                            <td className="px-3 py-2 text-xs tabular-nums font-semibold text-right text-[var(--ui-label)]">
                                                                                {total}
                                                                            </td>
                                                                            <td className="px-3 py-2 text-xs tabular-nums text-right font-semibold tenant-text">
                                                                                {pct}%
                                                                            </td>
                                                                        </tr>
                                                                    )
                                                                })}
                                                            </Fragment>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[var(--ui-separator)]">
                                    {editingId && (
                                        <div className="flex items-center gap-2 mr-auto">
                                            <button
                                                type="button"
                                                onClick={() => onPreviewPdf(`/admin/site-progress/reports/${editingId}/pdf`, `Daily_Report_${config?.site_name}_${form.date}.pdf`)}
                                                className="ui-btn-secondary"
                                            >
                                                <Eye className="w-4 h-4" aria-hidden="true" />
                                                Previzualizează
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDownloadPdf(`/admin/site-progress/reports/${editingId}/pdf`, `Daily_Report_${config?.site_name}_${form.date}.pdf`)}
                                                className="ui-btn-secondary"
                                            >
                                                <Download className="w-4 h-4" aria-hidden="true" />
                                                Export PDF
                                            </button>
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setModalOpen(false)}
                                        className="ui-btn-secondary"
                                    >
                                        Anulează
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={saving}
                                        className="ui-btn-primary disabled:opacity-60"
                                    >
                                        {saving ? 'Se salvează...' : 'Salvează Daily Report'}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
