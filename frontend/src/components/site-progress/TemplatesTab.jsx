import { useState, useRef } from 'react'
import { Copy, Download, Plus, Save, Trash2, Upload } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import SearchableSelect from '../SearchableSelect'

export default function TemplatesTab({ config, availableSites, authorizedEditors = [], onRefreshAll }) {
    const showToast = useUIStore((s) => s.showToast)

    // Edit current template (all JSON sites[] fields)
    const [meta, setMeta] = useState({
        site_name: config?.site_name || '',
        city: config?.city || '',
        client_name: config?.client_name || '',
        executioner: config?.executioner || 'Intervalle Group Solar',
        default_completed_by: config?.default_completed_by || '',
    })
    const [categories, setCategories] = useState(config?.categories_json || [])
    const [staffDefs, setStaffDefs] = useState(config?.staff_defs || [])
    const [machineDefs, setMachineDefs] = useState(config?.machine_defs || [])
    const [savingCfg, setSavingCfg] = useState(false)

    // Create blank config for an existing construction site
    const [newSiteId, setNewSiteId] = useState('')
    const [newSiteName, setNewSiteName] = useState('')
    const [creatingSite, setCreatingSite] = useState(false)

    // Clone template
    const [cloneTargetSiteId, setCloneTargetSiteId] = useState('')
    const [cloning, setCloning] = useState(false)

    // Backup JSON Import / Export
    const fileInputRef = useRef(null)
    const [backupFile, setBackupFile] = useState(null)
    const [dryPreview, setDryPreview] = useState(null)
    const [importing, setImporting] = useState(false)

    const handleSaveConfig = async (e) => {
        e.preventDefault()
        if (!config?.id) return
        setSavingCfg(true)
        try {
            await api.put(`/admin/site-progress/configs/${config.id}`, {
                ...meta,
                staff_defs: staffDefs.filter((s) => s.name?.trim()),
                machine_defs: machineDefs.filter((m) => m.name?.trim()),
                categories_json: categories,
            })
            showToast('Șablonul șantierului a fost salvat', 'success')
            onRefreshAll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvarea șablonului', 'error')
        } finally {
            setSavingCfg(false)
        }
    }

    const handleCreateNewConfig = async (e) => {
        e.preventDefault()
        const siteObj = (availableSites || []).find((s) => s.id === newSiteId)
        const finalName = (newSiteName || siteObj?.name || '').trim()
        if (!finalName) {
            showToast('Alege un șantier sau introdu numele', 'warning')
            return
        }
        setCreatingSite(true)
        try {
            await api.post('/admin/site-progress/configs', {
                site_id: siteObj?.id || null,
                site_name: finalName,
                city: finalName,
                client_name: siteObj?.client_name || '',
                executioner: 'Intervalle Group Solar',
                staff_defs: [
                    { id: `staff_${Date.now()}_1`, name: 'Mechanical' },
                    { id: `staff_${Date.now()}_2`, name: 'Electrical' },
                    { id: `staff_${Date.now()}_3`, name: 'Site Manager' },
                ],
                machine_defs: [
                    { id: `mach_${Date.now()}_1`, name: 'Excavator' },
                    { id: `mach_${Date.now()}_2`, name: 'Manitou' },
                ],
                categories_json: [],
            })
            showToast(`Configurație creată pentru ${finalName}`, 'success')
            setNewSiteId('')
            setNewSiteName('')
            onRefreshAll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la crearea configurației', 'error')
        } finally {
            setCreatingSite(false)
        }
    }

    const handleClone = async () => {
        if (!config?.id || !cloneTargetSiteId) {
            showToast('Selectează șantierul destinație', 'warning')
            return
        }
        const siteObj = (availableSites || []).find((s) => s.id === cloneTargetSiteId)
        if (!siteObj) return
        setCloning(true)
        try {
            await api.post(`/admin/site-progress/configs/${config.id}/clone`, {
                target_site_id: siteObj.id,
                target_site_name: siteObj.name,
                target_city: siteObj.name,
                target_client_name: siteObj.client_name || '',
            })
            showToast(`Șablonul a fost clonat pentru ${siteObj.name}`, 'success')
            setCloneTargetSiteId('')
            onRefreshAll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la clonare', 'error')
        } finally {
            setCloning(false)
        }
    }

    const handleExportBackup = async () => {
        try {
            const res = await api.get('/admin/site-progress/export-backup', { responseType: 'blob' })
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/json' }))
            const a = document.createElement('a')
            a.href = url
            a.setAttribute('download', `IGS_Daily_Report_Backup_${new Date().toISOString().slice(0, 10)}.json`)
            document.body.appendChild(a)
            a.click()
            a.remove()
            window.URL.revokeObjectURL(url)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la exportul backup-ului', 'error')
        }
    }

    const handleBackupFilePick = async (file) => {
        if (!file) return
        setBackupFile(file)
        setImporting(true)
        try {
            const fd = new FormData()
            fd.append('file', file)
            const res = await api.post('/admin/site-progress/import-backup', fd, {
                params: { dry_run: true },
            })
            setDryPreview(res.data)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Fișier backup invalid', 'error')
            setBackupFile(null)
            setDryPreview(null)
        } finally {
            setImporting(false)
        }
    }

    const confirmBackupImport = async () => {
        if (!backupFile) return
        setImporting(true)
        try {
            const fd = new FormData()
            fd.append('file', backupFile)
            const res = await api.post('/admin/site-progress/import-backup', fd, {
                params: { dry_run: false },
            })
            const d = res.data
            showToast(
                `Import finalizat: ${d.reports_created} Daily Reports noi (${d.reports_skipped_existing} existente sărite), ${d.weekly_created} Weekly noi`,
                'success'
            )
            setBackupFile(null)
            setDryPreview(null)
            onRefreshAll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la import', 'error')
        } finally {
            setImporting(false)
        }
    }

    const addCategory = () => {
        setCategories((p) => [
            ...p,
            { id: `cat_${Date.now()}`, name: 'Categorie nouă', items: [] },
        ])
    }

    const addItem = (catId) => {
        setCategories((p) =>
            p.map((c) =>
                c.id !== catId
                    ? c
                    : {
                        ...c,
                        items: [
                            ...(c.items || []),
                            { id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: 'Lucrare nouă', unit: 'pcs', planned: 0 },
                        ],
                    }
            )
        )
    }

    return (
        <div className="space-y-5">
            {/* Import / Export Backup JSON Card */}
            <div className="ui-card p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--ui-label)]">Backup Daily Report (.json)</h3>
                        <p className="text-xs text-[var(--ui-label-secondary)]">
                            Import idempotent (nu dublează șantierele și nu suprascrie rapoartele existente) și export compatibil 1:1.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json,application/json"
                            className="hidden"
                            onChange={(e) => handleBackupFilePick(e.target.files?.[0])}
                        />
                        <button
                            type="button"
                            onClick={handleExportBackup}
                            className="ui-btn-secondary"
                        >
                            <Download className="w-4 h-4" aria-hidden="true" />
                            Export Backup JSON
                        </button>
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={importing}
                            className="ui-btn-secondary disabled:opacity-50"
                        >
                            <Upload className="w-4 h-4" aria-hidden="true" />
                            Import Backup JSON
                        </button>
                    </div>
                </div>

                {dryPreview && (
                    <div className="ui-inset-card p-4 space-y-3">
                        <div className="text-xs font-semibold text-[var(--ui-label)]">
                            Previzualizare import: <span className="tenant-text">{backupFile?.name}</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                            <div>Șantiere potrivite în DB: <strong>{dryPreview.sites_matched_db?.length || 0}</strong></div>
                            <div>Șantiere noi: <strong>{dryPreview.sites_created_db?.length || 0}</strong></div>
                            <div>Daily Reports noi / sărite: <strong>{dryPreview.reports_created} / {dryPreview.reports_skipped_existing}</strong></div>
                            <div>Weekly Reports noi / sărite: <strong>{dryPreview.weekly_created} / {dryPreview.weekly_skipped_existing}</strong></div>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setBackupFile(null)
                                    setDryPreview(null)
                                }}
                                className="ui-btn-secondary !h-8 text-xs font-medium"
                            >
                                Anulează
                            </button>
                            <button
                                type="button"
                                onClick={confirmBackupImport}
                                disabled={importing}
                                className="ui-btn-primary !h-8 text-xs font-semibold"
                            >
                                {importing ? 'Se importă...' : 'Confirmă importul'}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Create Blank Site Progress Config OR Clone */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form onSubmit={handleCreateNewConfig} className="ui-card p-5 space-y-3">
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--ui-label)]">Adaugă șantier nou în Rapoarte</h3>
                        <p className="text-xs text-[var(--ui-label-secondary)]">
                            Creează o configurație nouă legată de un șantier din Pontaj Digital.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-[190px]">
                            <SearchableSelect
                                value={newSiteId}
                                onChange={(sid) => {
                                    setNewSiteId(sid)
                                    const s = (availableSites || []).find((x) => x.id === sid)
                                    if (s && !newSiteName) setNewSiteName(s.name)
                                }}
                                placeholder="— Șantier din DB (opțional) —"
                                emptyLabel="— Șantier din DB (opțional) —"
                                searchPlaceholder="Caută șantier..."
                                allowClear={true}
                                options={(availableSites || []).map((s) => ({ value: s.id, label: s.name }))}
                                triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                            />
                        </div>
                        <input
                            type="text"
                            value={newSiteName}
                            onChange={(e) => setNewSiteName(e.target.value)}
                            placeholder="Nume șantier..."
                            aria-label="Nume șantier nou"
                            className="flex-1 min-w-[140px] h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                        />
                        <button
                            type="submit"
                            disabled={creatingSite || (!newSiteId && !newSiteName.trim())}
                            className="ui-btn-secondary disabled:opacity-50"
                        >
                            <Plus className="w-4 h-4" aria-hidden="true" />
                            Creează
                        </button>
                    </div>
                </form>

                {config && (
                    <div className="ui-card p-5 space-y-3">
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-[var(--ui-label)]">Clonează șablonul „{config.site_name}”</h3>
                            <p className="text-xs text-[var(--ui-label-secondary)]">
                                Copiază categoriile, lucrările, rolurile și utilajele pe un alt șantier existent.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex-1 min-w-[200px]">
                                <SearchableSelect
                                    value={cloneTargetSiteId}
                                    onChange={(val) => setCloneTargetSiteId(val)}
                                    placeholder="— Alege șantier destinație —"
                                    emptyLabel="— Alege șantier destinație —"
                                    searchPlaceholder="Caută șantier..."
                                    allowClear={true}
                                    options={(availableSites || []).map((s) => ({ value: s.id, label: s.name }))}
                                    triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={handleClone}
                                disabled={cloning || !cloneTargetSiteId}
                                className="ui-btn-secondary disabled:opacity-50"
                            >
                                <Copy className="w-4 h-4" aria-hidden="true" />
                                {cloning ? 'Se clonează...' : 'Clonează șablon'}
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Edit Current Site Template (Metadata + Staff Roles + Machines + Categories/Items) */}
            {config && (
                <form onSubmit={handleSaveConfig} className="ui-card p-5 space-y-6">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--ui-separator)] pb-3">
                        <h3 className="text-sm font-bold text-[var(--ui-label)]">Configurare șantier &amp; șablon lucrări</h3>
                        <button
                            type="submit"
                            disabled={savingCfg}
                            className="ui-btn-primary disabled:opacity-60"
                        >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            {savingCfg ? 'Se salvează...' : 'Salvează șablonul'}
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Nume șantier</label>
                            <input
                                type="text"
                                value={meta.site_name}
                                onChange={(e) => setMeta((p) => ({ ...p, site_name: e.target.value }))}
                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Oraș</label>
                            <input
                                type="text"
                                value={meta.city}
                                onChange={(e) => setMeta((p) => ({ ...p, city: e.target.value }))}
                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Client</label>
                            <input
                                type="text"
                                value={meta.client_name}
                                onChange={(e) => setMeta((p) => ({ ...p, client_name: e.target.value }))}
                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Executant (PDF)</label>
                            <input
                                type="text"
                                value={meta.executioner}
                                onChange={(e) => setMeta((p) => ({ ...p, executioner: e.target.value }))}
                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Completat implicit de</label>
                            <SearchableSelect
                                value={meta.default_completed_by}
                                onChange={(val) => setMeta((p) => ({ ...p, default_completed_by: val }))}
                                allowClear={true}
                                placeholder="— Automat (Super Admin conectat) —"
                                emptyLabel="— Automat (Super Admin conectat) —"
                                searchPlaceholder="Caută Super Admin..."
                                options={(authorizedEditors || []).map((ed) => ({
                                    value: ed.full_name,
                                    label: ed.full_name,
                                    subLabel: ed.email ? `Super Admin · ${ed.email}` : 'Super Admin',
                                }))}
                                triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm"
                            />
                        </div>
                    </div>

                    {/* Staff Roles & Machines Editors */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="ui-inset-card p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">
                                    Calificări personal ({staffDefs.length})
                                </h4>
                                <button
                                    type="button"
                                    onClick={() => setStaffDefs((p) => [...p, { id: `staff_${Date.now()}`, name: 'Rol nou' }])}
                                    className="ui-btn-secondary !h-8 !px-3 text-xs font-medium"
                                >
                                    <Plus className="w-3 h-3" aria-hidden="true" />
                                    Rol
                                </button>
                            </div>
                            <div className="space-y-1.5">
                                {staffDefs.map((sd) => (
                                    <div key={sd.id} className="flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={sd.name}
                                            onChange={(e) =>
                                                setStaffDefs((p) => p.map((x) => (x.id === sd.id ? { ...x, name: e.target.value } : x)))
                                            }
                                            aria-label="Nume rol personal"
                                            className="flex-1 h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-xs text-[var(--ui-label)] outline-none"
                                        />
                                        <button
                                            type="button"
                                            aria-label={`Șterge rol ${sd.name}`}
                                            onClick={() => setStaffDefs((p) => p.filter((x) => x.id !== sd.id))}
                                            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/10"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="ui-inset-card p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">
                                    Utilaje șantier ({machineDefs.length})
                                </h4>
                                <button
                                    type="button"
                                    onClick={() => setMachineDefs((p) => [...p, { id: `mach_${Date.now()}`, name: 'Utilaj nou' }])}
                                    className="ui-btn-secondary !h-8 !px-3 text-xs font-medium"
                                >
                                    <Plus className="w-3 h-3" aria-hidden="true" />
                                    Utilaj
                                </button>
                            </div>
                            <div className="space-y-1.5">
                                {machineDefs.map((md) => (
                                    <div key={md.id} className="flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={md.name}
                                            onChange={(e) =>
                                                setMachineDefs((p) => p.map((x) => (x.id === md.id ? { ...x, name: e.target.value } : x)))
                                            }
                                            aria-label="Nume utilaj"
                                            className="flex-1 h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-xs text-[var(--ui-label)] outline-none"
                                        />
                                        <button
                                            type="button"
                                            aria-label={`Șterge utilaj ${md.name}`}
                                            onClick={() => setMachineDefs((p) => p.filter((x) => x.id !== md.id))}
                                            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/10"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Categories & Planned Totals */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">
                                Categorii &amp; lucrări ({categories.length})
                            </h4>
                            <button
                                type="button"
                                onClick={addCategory}
                                className="ui-btn-secondary !h-8 !px-3.5 text-xs font-medium"
                            >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                Categorie nouă
                            </button>
                        </div>

                        {categories.map((cat) => (
                            <div key={cat.id} className="ui-inset-card p-3.5 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <input
                                        type="text"
                                        value={cat.name}
                                        onChange={(e) =>
                                            setCategories((p) => p.map((c) => (c.id === cat.id ? { ...c, name: e.target.value } : c)))
                                        }
                                        aria-label="Nume categorie"
                                        className="font-semibold text-sm h-9 px-3.5 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] outline-none"
                                    />
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => addItem(cat.id)}
                                            className="ui-btn-secondary !h-8 !px-3 text-xs font-medium"
                                        >
                                            <Plus className="w-3 h-3" aria-hidden="true" />
                                            Lucrare
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`Șterge categoria ${cat.name}`}
                                            onClick={() => setCategories((p) => p.filter((c) => c.id !== cat.id))}
                                            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/10"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    {(cat.items || []).map((it) => (
                                        <div key={it.id} className="grid grid-cols-12 gap-2 items-center">
                                            <input
                                                type="text"
                                                value={it.name}
                                                onChange={(e) =>
                                                    setCategories((p) =>
                                                        p.map((c) =>
                                                            c.id !== cat.id
                                                                ? c
                                                                : {
                                                                    ...c,
                                                                    items: c.items.map((x) => (x.id === it.id ? { ...x, name: e.target.value } : x)),
                                                                }
                                                        )
                                                    )
                                                }
                                                aria-label="Nume lucrare"
                                                className="col-span-6 h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-xs text-[var(--ui-label)] outline-none"
                                            />
                                            <input
                                                type="text"
                                                value={it.unit}
                                                onChange={(e) =>
                                                    setCategories((p) =>
                                                        p.map((c) =>
                                                            c.id !== cat.id
                                                                ? c
                                                                : {
                                                                    ...c,
                                                                    items: c.items.map((x) => (x.id === it.id ? { ...x, unit: e.target.value } : x)),
                                                                }
                                                        )
                                                    )
                                                }
                                                aria-label="Unitate de măsură"
                                                className="col-span-2 h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-xs text-[var(--ui-label)] outline-none"
                                            />
                                            <input
                                                type="number"
                                                step="any"
                                                value={it.planned}
                                                onChange={(e) =>
                                                    setCategories((p) =>
                                                        p.map((c) =>
                                                            c.id !== cat.id
                                                                ? c
                                                                : {
                                                                    ...c,
                                                                    items: c.items.map((x) => (x.id === it.id ? { ...x, planned: Number(e.target.value || 0) } : x)),
                                                                }
                                                        )
                                                    )
                                                }
                                                aria-label="Cantitate planificată"
                                                className="col-span-3 h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[16px] sm:text-xs text-right tabular-nums text-[var(--ui-label)] outline-none"
                                            />
                                            <button
                                                type="button"
                                                aria-label={`Șterge ${it.name}`}
                                                onClick={() =>
                                                    setCategories((p) =>
                                                        p.map((c) =>
                                                            c.id !== cat.id ? c : { ...c, items: c.items.filter((x) => x.id !== it.id) }
                                                        )
                                                    )
                                                }
                                                className="col-span-1 w-8 h-8 rounded-full flex items-center justify-center mx-auto text-red-600 dark:text-red-400 hover:bg-red-500/10"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </form>
            )}
        </div>
    )
}
