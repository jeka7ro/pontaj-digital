import { useState, useEffect } from 'react'
import { BarChart3, CalendarDays, ClipboardList, Download, Gauge, Grid, Lock, Settings, X } from 'lucide-react'
import api from '../../lib/api'
import { useAdminStore } from '../../store/adminStore'
import { useUIStore } from '../../store/uiStore'
import SearchableSelect from '../../components/SearchableSelect'
import ProgressDashboardTab from '../../components/site-progress/ProgressDashboardTab'
import DailyReportsTab from '../../components/site-progress/DailyReportsTab'
import WeeklyReportsTab from '../../components/site-progress/WeeklyReportsTab'
import ContorizareTab from '../../components/site-progress/ContorizareTab'
import RowTrackingTab from '../../components/site-progress/RowTrackingTab'
import TemplatesTab from '../../components/site-progress/TemplatesTab'

const TABS = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'reports', label: 'Rapoarte zilnice', icon: ClipboardList },
    { id: 'weekly', label: 'Weekly Reports', icon: CalendarDays },
    { id: 'contorizare', label: 'Contorizare', icon: Gauge },
    { id: 'rows', label: 'Evidență pe rânduri', icon: Grid },
    { id: 'templates', label: 'Șantiere & Șabloane', icon: Settings },
]

export default function SiteProgressPage() {
    const { admin } = useAdminStore()
    const showToast = useUIStore((s) => s.showToast)

    const [activeTab, setActiveTab] = useState('dashboard')
    const [configs, setConfigs] = useState([])
    const [availableSites, setAvailableSites] = useState([])
    const [authorizedEditors, setAuthorizedEditors] = useState([])
    const [selectedConfigId, setSelectedConfigId] = useState('')

    const [overview, setOverview] = useState(null)
    const [reports, setReports] = useState([])
    const [weeklies, setWeeklies] = useState([])
    const [loadingMeta, setLoadingMeta] = useState(true)
    const [loadingData, setLoadingData] = useState(false)

    // PDF Preview sheet state
    const [pdfPreview, setPdfPreview] = useState(null) // { url, filename }

    const isSuperAdmin = Boolean(admin?.is_super_admin)

    const closePdfPreview = () => {
        setPdfPreview((prev) => {
            if (prev?.url) window.URL.revokeObjectURL(prev.url)
            return null
        })
    }

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape' && pdfPreview) closePdfPreview()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [pdfPreview])

    useEffect(() => {
        return () => {
            if (pdfPreview?.url) window.URL.revokeObjectURL(pdfPreview.url)
        }
    }, [pdfPreview])

    const fetchConfigs = async (keepSelection = true) => {
        if (!isSuperAdmin) {
            setLoadingMeta(false)
            return
        }
        setLoadingMeta(true)
        try {
            const res = await api.get('/admin/site-progress/configs')
            const list = res.data?.configs || []
            setConfigs(list)
            setAvailableSites(res.data?.available_sites || [])
            setAuthorizedEditors(res.data?.authorized_editors || [])
            if (!keepSelection || !selectedConfigId || !list.some((c) => c.id === selectedConfigId)) {
                setSelectedConfigId(list[0]?.id || '')
            }
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la încărcarea șantierelor', 'error')
        } finally {
            setLoadingMeta(false)
        }
    }

    const fetchSiteData = async (cfgId = selectedConfigId, signal = undefined) => {
        if (!isSuperAdmin || !cfgId) return
        setLoadingData(true)
        try {
            const [ovRes, repRes, wkRes] = await Promise.all([
                api.get('/admin/site-progress/overview', { params: { config_id: cfgId }, signal }),
                api.get('/admin/site-progress/reports', { params: { config_id: cfgId }, signal }),
                api.get('/admin/site-progress/weekly-reports', { params: { config_id: cfgId }, signal }),
            ])
            setOverview(ovRes.data)
            setReports(repRes.data?.reports || [])
            setWeeklies(wkRes.data?.weekly_reports || [])
        } catch (err) {
            if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return
            showToast(err.response?.data?.detail || 'Eroare la încărcarea datelor de progres', 'error')
        } finally {
            setLoadingData(false)
        }
    }

    useEffect(() => {
        fetchConfigs(true)
    }, [isSuperAdmin])

    useEffect(() => {
        if (!selectedConfigId) return
        const controller = new AbortController()
        fetchSiteData(selectedConfigId, controller.signal)
        return () => controller.abort()
    }, [selectedConfigId])

    const handleDownloadPdf = async (endpoint, filename) => {
        try {
            const res = await api.get(endpoint, { responseType: 'blob' })
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
            const a = document.createElement('a')
            a.href = url
            a.setAttribute('download', filename)
            document.body.appendChild(a)
            a.click()
            a.remove()
            window.URL.revokeObjectURL(url)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la generarea PDF-ului', 'error')
        }
    }

    const handlePreviewPdf = async (endpoint, filename) => {
        try {
            const res = await api.get(endpoint, { responseType: 'blob' })
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
            setPdfPreview((prev) => {
                if (prev?.url) window.URL.revokeObjectURL(prev.url)
                return { url, filename }
            })
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la previzualizarea PDF-ului', 'error')
        }
    }

    if (!isSuperAdmin) {
        return (
            <div className="w-full">
                <div className="ui-card p-8 max-w-lg flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-red-500/12 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                        <h2 className="text-base font-bold text-[var(--ui-label)]">Acces restricționat Super Admin</h2>
                        <p className="text-sm text-[var(--ui-label-secondary)] mt-1">
                            Modulul „Rapoarte Șantier (Daily &amp; Weekly)” este disponibil momentan exclusiv pentru Super Admin.
                        </p>
                    </div>
                </div>
            </div>
        )
    }

    const activeConfig = configs.find((c) => c.id === selectedConfigId) || null
    const editorsList =
        authorizedEditors.length > 0
            ? authorizedEditors
            : admin?.full_name
                ? [{ id: admin.id, full_name: admin.full_name, email: admin.email || '', role: admin.role || 'SUPER_ADMIN' }]
                : []

    return (
        <div className="w-full space-y-5">
            {/* Top Selector + Segmented Tab Strip */}
            <div className="ui-card p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3.5">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 min-w-0">
                    <label htmlFor="site-progress-select" className="text-xs font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] whitespace-nowrap shrink-0">
                        Șantier activ
                    </label>
                    <SearchableSelect
                        id="site-progress-select"
                        value={selectedConfigId}
                        onChange={(val) => setSelectedConfigId(val)}
                        showEmptyOption={false}
                        autoWidth={true}
                        placeholder={loadingMeta ? 'Se încarcă...' : 'Niciun șantier configurat'}
                        searchPlaceholder="Caută șantier..."
                        options={configs.map((c) => ({
                            value: c.id,
                            label: c.site_name,
                            subLabel: `${c.daily_reports_count} Daily · ${c.weekly_reports_count} Weekly`,
                        }))}
                        triggerClassName="min-w-[220px] !bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                    />
                </div>

                <div className="max-w-full overflow-x-auto hide-scrollbar shrink-0">
                    <div className="ui-segmented" role="tablist" aria-label="Secțiuni Rapoarte Șantier">
                        {TABS.map((t) => {
                            const Icon = t.icon
                            const active = activeTab === t.id
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => setActiveTab(t.id)}
                                    className={`ui-segment whitespace-nowrap inline-flex items-center gap-1.5 ${active ? 'ui-segment-active' : ''}`}
                                >
                                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{t.label}</span>
                                </button>
                            )
                        })}
                    </div>
                </div>
            </div>

            {/* Active Tab Body */}
            {activeTab === 'dashboard' && (
                <ProgressDashboardTab overview={overview} loading={loadingData} />
            )}

            {activeTab === 'reports' && (
                <DailyReportsTab
                    config={activeConfig}
                    reports={reports}
                    loading={loadingData}
                    authorizedEditors={editorsList}
                    currentAdmin={admin}
                    onRefresh={() => fetchSiteData(selectedConfigId)}
                    onDownloadPdf={handleDownloadPdf}
                    onPreviewPdf={handlePreviewPdf}
                />
            )}

            {activeTab === 'weekly' && (
                <WeeklyReportsTab
                    config={activeConfig}
                    weeklies={weeklies}
                    loading={loadingData}
                    onRefresh={() => fetchSiteData(selectedConfigId)}
                    onDownloadPdf={handleDownloadPdf}
                    onPreviewPdf={handlePreviewPdf}
                />
            )}

            {activeTab === 'contorizare' && (
                <ContorizareTab config={activeConfig} />
            )}

            {activeTab === 'rows' && (
                <RowTrackingTab config={activeConfig} />
            )}

            {activeTab === 'templates' && (
                <TemplatesTab
                    key={activeConfig?.id || 'none'}
                    config={activeConfig}
                    availableSites={availableSites}
                    authorizedEditors={editorsList}
                    onRefreshAll={() => {
                        fetchConfigs(true)
                        if (selectedConfigId) fetchSiteData(selectedConfigId)
                    }}
                />
            )}

            {/* Apple Sheet PDF Preview Modal */}
            {pdfPreview && (
                <div
                    className="ui-sheet-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 overscroll-contain"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) closePdfPreview()
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="pdf-preview-title"
                        className="ui-sheet w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden"
                    >
                        <div className="ui-sheet-header px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
                            <div className="min-w-0">
                                <h2 id="pdf-preview-title" className="text-sm sm:text-base font-bold text-[var(--ui-label)] truncate">
                                    Previzualizare PDF · {pdfPreview.filename}
                                </h2>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <a
                                    href={pdfPreview.url}
                                    download={pdfPreview.filename}
                                    className="ui-btn-primary"
                                >
                                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                    Descarcă PDF
                                </a>
                                <button
                                    type="button"
                                    onClick={closePdfPreview}
                                    aria-label="Închide previzualizarea PDF"
                                    className="ui-btn-secondary !w-9 !h-9 !p-0"
                                >
                                    <X className="w-4 h-4" aria-hidden="true" />
                                </button>
                            </div>
                        </div>
                        <div className="flex-1 bg-neutral-100 dark:bg-neutral-900 overflow-hidden">
                            <iframe
                                src={pdfPreview.url}
                                title={`Previzualizare ${pdfPreview.filename}`}
                                className="w-full h-full border-0"
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
