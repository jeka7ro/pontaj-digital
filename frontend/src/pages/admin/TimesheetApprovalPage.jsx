import { useState, useEffect, useRef } from 'react'
import api from '../../lib/api'
import { Calendar, Clock, Users, Coffee, Building2, Activity, RefreshCw, CheckCircle, Loader2, Timer, Image, X, ChevronLeft, ChevronRight, Phone, Mail, MapPin, FileText, ArrowLeft, FileDown, FileSpreadsheet, Search, AlertTriangle, ChevronDown, ChevronUp, UserX } from 'lucide-react'
import DataTable from '../../components/DataTable'
import { useTranslation } from 'react-i18next'
import { useUIStore } from '../../store/uiStore'
import { formatDateBerlin, getTodayBerlin } from '../../lib/date'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/api', '') || ''

// Date helpers
function toISO(d) { return formatDateBerlin(d) }
function startOfWeek(d) {
    const day = d.getDay()
    const diff = d.getDate() - day + (day === 0 ? -6 : 1)
    return new Date(d.getFullYear(), d.getMonth(), diff)
}

const PERIOD_PRESETS = [
    { key: 'today', label: 'timesheets.period.today', get: () => { const t = new Date(); return { from: toISO(t), to: toISO(t) } } },
    { key: 'yesterday', label: 'timesheets.period.yesterday', get: () => { const d = new Date(); d.setDate(d.getDate() - 1); return { from: toISO(d), to: toISO(d) } } },
    { key: 'week', label: 'timesheets.period.week', get: () => { const now = new Date(); return { from: toISO(startOfWeek(now)), to: toISO(now) } } },
    { key: 'month', label: 'timesheets.period.month', get: () => { const now = new Date(); return { from: toISO(new Date(now.getFullYear(), now.getMonth(), 1)), to: toISO(now) } } },
    { key: 'year', label: 'timesheets.period.year', get: () => { const now = new Date(); return { from: `${now.getFullYear()}-01-01`, to: toISO(now) } } },
    { key: 'lastyear', label: 'timesheets.period.last_year', get: () => { const y = new Date().getFullYear() - 1; return { from: `${y}-01-01`, to: `${y}-12-31` } } },
]

export default function TimesheetApprovalPage() {
    const { t } = useTranslation()
    const { showDialog } = useUIStore()
    const [workers, setWorkers] = useState([])
    const [loading, setLoading] = useState(true)
    const today = getTodayBerlin()
    const [dateFrom, setDateFrom] = useState(today)
    const [dateTo, setDateTo] = useState(today)
    const [activePeriod, setActivePeriod] = useState('today')
    const [lastRefresh, setLastRefresh] = useState(null)
    const refreshTimer = useRef(null)
    const isRange = dateFrom !== dateTo

    useEffect(() => {
        localStorage.setItem('pontaj_dateFrom', dateFrom)
        localStorage.setItem('pontaj_dateTo', dateTo)
        localStorage.setItem('pontaj_activePeriod', activePeriod)
    }, [dateFrom, dateTo, activePeriod])

    // Worker detail drawer
    const [selectedWorker, setSelectedWorker] = useState(null)
    const [workerDetail, setWorkerDetail] = useState(null)
    const [detailLoading, setDetailLoading] = useState(false)

    // Activity detail popup
    const [activityPopup, setActivityPopup] = useState(null) // { worker, anchorRect }

    // Photos
    const [photos, setPhotos] = useState([])
    const [showPhotoModal, setShowPhotoModal] = useState(false)
    const [selectedPhoto, setSelectedPhoto] = useState(null)

    // Filtering
    const [searchTerm, setSearchTerm] = useState('')

    // Missing workers
    const [missingWorkers, setMissingWorkers] = useState([])
    const [showMissing, setShowMissing] = useState(false)

    // Live clock
    const [now, setNow] = useState(Date.now())
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(t)
    }, [])

    useEffect(() => {
        fetchWorkers()
        fetchPhotos()
        refreshTimer.current = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return
            if (dateTo === today) fetchWorkers(true)
        }, 45000)
        return () => clearInterval(refreshTimer.current)
    }, [dateFrom, dateTo])

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (showPhotoModal) setShowPhotoModal(false)
                else if (activityPopup) setActivityPopup(null)
                else if (selectedWorker) setSelectedWorker(null)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [showPhotoModal, activityPopup, selectedWorker])

    const fetchWorkers = async (isBackground = false) => {
        try {
            if (!isBackground) setLoading(true)
            if (!isRange) {
                const response = await api.get('/admin/timesheets/active-workers', {
                    params: { target_date: dateFrom }
                })
                setWorkers(response.data.active_workers || [])
                setMissingWorkers(response.data.missing_workers || [])
            } else {
                // Multi-day: fetch each day, then AGGREGATE per worker
                const start = new Date(dateFrom)
                const end = new Date(dateTo)
                const maxDays = Math.min(31, Math.ceil((end - start) / 86400000) + 1)
                const dates = []
                for (let i = 0; i < maxDays; i++) {
                    const d = new Date(start)
                    d.setDate(d.getDate() + i)
                    if (d > end) break
                    dates.push(toISO(d))
                }
                const results = await Promise.all(
                    dates.map(d => api.get('/admin/timesheets/active-workers', { params: { target_date: d } }).catch(() => ({ data: { active_workers: [] } })))
                )

                // Aggregate per worker_id
                const workerMap = {}
                results.forEach((res) => {
                    (res.data.active_workers || []).forEach(w => {
                        if (!workerMap[w.worker_id]) {
                            workerMap[w.worker_id] = {
                                worker_id: w.worker_id,
                                worker_name: w.worker_name,
                                employee_code: w.employee_code,
                                avatar_path: w.avatar_path,
                                site_name: w.site_name,
                                worked_hours: 0,
                                break_hours: 0,
                                days_count: 0,
                                activities: {},
                                sites: new Set(),
                                // keep last status
                                status: 'terminat',
                                check_in_time: null,
                                check_out_time: null,
                                is_on_break: false,
                            }
                        }
                        const agg = workerMap[w.worker_id]
                        agg.worked_hours += (w.worked_hours || 0)
                        agg.break_hours += (w.break_hours || 0)
                        agg.days_count += 1
                        if (w.site_name) agg.sites.add(w.site_name)
                        // Last active status wins
                        if (w.status === 'activ') { agg.status = 'activ'; agg.is_on_break = false }
                        else if (w.status === 'pauză' && agg.status !== 'activ') { agg.status = 'pauză'; agg.is_on_break = true }
                        // Merge activities
                        ; (w.activities || []).forEach(a => {
                            const key = `${a.name}|${a.unit_type}`
                            if (!agg.activities[key]) agg.activities[key] = { name: a.name, quantity: 0, unit_type: a.unit_type }
                            agg.activities[key].quantity += a.quantity
                        })
                    })
                })

                // Convert to array
                const aggregated = Object.values(workerMap).map(w => ({
                    ...w,
                    site_name: [...w.sites].join(', '),
                    activities: Object.values(w.activities),
                }))
                setWorkers(aggregated)
            }
            setLastRefresh(new Date())
        } catch (error) {
            console.error('Error fetching workers:', error)
        } finally {
            setLoading(false)
        }
    }

    const fetchPhotos = async () => {
        try {
            const res = await api.get('/site-photos', { params: { target_date: dateFrom, per_page: 50 } })
            setPhotos(res.data?.photos || [])
        } catch (e) { console.error('Photos fetch error:', e) }
    }

    const openWorkerDetail = async (worker) => {
        setSelectedWorker(worker)
        setDetailLoading(true)
        try {
            const res = await api.get(`/admin/timesheets/worker/${worker.worker_id}/history`)
            setWorkerDetail(res.data)
        } catch (e) {
            console.error('Error fetching worker detail:', e)
            setWorkerDetail(null)
        } finally {
            setDetailLoading(false)
        }
    }

    const closeWorkerDetail = () => { setSelectedWorker(null); setWorkerDetail(null) }

    const formatHours = (hours) => {
        if (!hours || hours <= 0) return '0h 00m'
        const h = Math.floor(hours)
        const m = Math.round((hours - h) * 60)
        return `${h}h ${String(m).padStart(2, '0')}m`
    }

    const getLiveHours = (w) => {
        if (isRange) {
            // For ranges, hours are pre-aggregated
            return { worked: w.worked_hours || 0, onSite: (w.worked_hours || 0) + (w.break_hours || 0), breakH: w.break_hours || 0 }
        }
        if (w.status === 'terminat' || !w.check_in_time) {
            return { worked: w.worked_hours || 0, onSite: (w.worked_hours || 0) + (w.break_hours || 0), breakH: w.break_hours || 0 }
        }
        const checkin = new Date(w.check_in_time).getTime()
        let elapsed = (now - checkin) / 3600000
        let breakH = w.break_hours || 0
        const worked = Math.max(0, elapsed - breakH)
        return { worked, onSite: elapsed, breakH }
    }

    const isToday = dateFrom === today && dateTo === today

    const handlePreset = (preset) => {
        const range = preset.get()
        setDateFrom(range.from)
        setDateTo(range.to)
        setActivePeriod(preset.key)
    }

    const activeCount = workers.filter(w => w.status === 'activ').length
    const breakCount = workers.filter(w => w.status === 'pauză').length
    const finishedCount = workers.filter(w => w.status === 'terminat').length
    const totalWorked = workers.reduce((sum, w) => sum + getLiveHours(w).worked, 0)
    const totalBreak = workers.reduce((sum, w) => sum + (w.break_hours || 0), 0)

    const filteredWorkers = workers.filter(w => {
        if (!searchTerm) return true
        const term = searchTerm.toLowerCase()
        return (
            w.worker_name?.toLowerCase().includes(term) ||
            w.site_name?.toLowerCase().includes(term) ||
            w.employee_code?.toLowerCase().includes(term)
        )
    })

    const columns = [
        {
            key: 'worker_name',
            label: t('users.employee_col'),
            sortable: true,
            render: (w) => (
                <button onClick={() => openWorkerDetail(w)} className="flex items-center gap-3 text-left hover:opacity-80 transition-opacity group">
                    <AvatarImg path={w.avatar_path} name={w.worker_name} size="w-9 h-9" textSize="text-sm" />
                    <div>
                        <p className="text-sm font-semibold tenant-text group-hover:underline">{w.worker_name}</p>
                        <p className="text-xs text-slate-500">{w.employee_code}</p>
                    </div>
                </button>
            )
        },
        {
            key: 'site_name',
            label: t('common.site'),
            sortable: true,
            render: (w) => (
                <span className="text-sm text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    {w.site_name || '—'}
                </span>
            )
        },
        ...(isRange ? [{
            key: 'days_count',
            label: t('common.days'),
            sortable: true,
            render: (w) => (
                <div>
                    <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{w.days_count || 1}</span>
                    <span className="text-xs text-slate-400 ml-1">zile</span>
                </div>
            )
        }] : [{
            key: 'check_in_time',
            label: t('dashboard.check_in'),
            sortable: true,
            render: (w) => (
                <div>
                    <div className="text-sm text-slate-700 dark:text-slate-300">
                        {w.check_in_time ? new Date(w.check_in_time).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit' }) : '—'}
                    </div>
                    {w.check_out_time && (
                        <div className="text-xs text-slate-400">
                            → {new Date(w.check_out_time).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit' })}
                        </div>
                    )}
                </div>
            )
        }]),
        {
            key: 'onSite',
            label: t('timesheets.time_on_site'),
            sortable: false,
            render: (w) => {
                const live = getLiveHours(w)
                return <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{formatHours(live.onSite)}</span>
            }
        },
        {
            key: 'break_hours',
            label: t('timesheets.kpi.on_break'),
            sortable: false,
            render: (w) => {
                const live = getLiveHours(w)
                return live.breakH > 0 ? (
                    <span className="text-sm text-orange-500 font-medium">{formatHours(live.breakH)}</span>
                ) : <span className="text-sm text-slate-400">—</span>
            }
        },
        {
            key: 'worked_hours',
            label: t('timesheets.total_shift'),
            sortable: false,
            render: (w) => {
                const live = getLiveHours(w)
                return (
                    <div className="flex items-center gap-1">
                        <span className={`text-sm font-bold tabular-nums ${w.status === 'terminat' ? 'text-slate-700 dark:text-slate-300' : 'tenant-text'}`}>
                            {formatHours(live.worked)}
                        </span>
                        {w.status !== 'terminat' && isToday && (
                            <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                        )}
                    </div>
                )
            }
        },
        {
            key: 'status',
            label: t('common.status'),
            sortable: true,
            render: (w) => <StatusBadge status={w.status} is_on_break={w.is_on_break} />
        },
        {
            key: 'activities',
            label: t('dashboard.activities'),
            sortable: false,
            render: (w) => (
                w.activities && w.activities.length > 0 ? (
                    <button
                        onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect()
                            setActivityPopup(activityPopup?.worker_id === w.worker_id ? null : { ...w, anchorRect: rect })
                        }}
                        className="flex flex-wrap gap-1 text-left group cursor-pointer"
                    >
                        <span className="inline-flex items-center gap-1 text-xs tenant-badge px-2 py-0.5 rounded-full border border-[var(--tenant-accent-border)] font-medium transition-colors">
                            <Activity className="w-3 h-3" />
                            {w.activities.length} activit{w.activities.length === 1 ? 'ate' : 'ăți'}
                        </span>
                    </button>
                ) : <span className="text-xs text-slate-400">—</span>
            )
        }
    ]

    return (
        <div className="p-4 sm:p-6 lg:p-7 max-w-[1600px] mx-auto min-h-full">
            {/* Page Header & Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{t('timesheets.title')}</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t('timesheets.subtitle')}</p>
                </div>
                <div className="flex items-center gap-2.5">
                    <button
                        type="button"
                        onClick={async () => {
                            try {
                                const response = await api.get('/admin/timesheets/export/excel', {
                                    params: { date_from: dateFrom, date_to: dateTo },
                                    responseType: 'blob'
                                })
                                const url = window.URL.createObjectURL(new Blob([response.data]))
                                const link = document.createElement('a')
                                link.href = url
                                link.setAttribute('download', `pontaje_${dateFrom}_${dateTo}.xlsx`)
                                document.body.appendChild(link)
                                link.click()
                                link.remove()
                                window.URL.revokeObjectURL(url)
                            } catch (error) {
                                showDialog({ type: 'danger', title: 'Eroare Export', message: 'Eroare la export: ' + (error.response?.data?.detail || error.message), confirmText: 'OK', cancelText: null })
                            }
                        }}
                        className="flex items-center gap-1.5 px-5 h-10 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition-all whitespace-nowrap"
                    >
                        <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                        <span className="hidden sm:inline">{t('common.export')}</span>
                    </button>
                    <button type="button" onClick={fetchWorkers} className="ui-btn-primary flex items-center gap-1.5 px-5 h-10 rounded-full text-sm font-semibold whitespace-nowrap">
                        <RefreshCw className="w-4 h-4" aria-hidden="true" /> 
                        <span className="hidden sm:inline">Refresh</span>
                    </button>
                    {lastRefresh && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums hidden sm:inline">{lastRefresh.toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                    )}
                </div>
            </div>

            {/* Period Selector (Apple Segmented Pill Bar) */}
            <div className="ui-card p-2.5 mb-6 overflow-x-auto hide-scrollbar">
                <div className="flex items-center justify-between w-full min-w-max gap-4 px-1">
                    <div className="ui-segmented">
                        {PERIOD_PRESETS.map(preset => (
                            <button
                                type="button"
                                key={preset.key}
                                onClick={() => handlePreset(preset)}
                                className={`ui-segment ${activePeriod === preset.key ? 'ui-segment-active' : ''}`}
                            >
                                {t(preset.label)}
                            </button>
                        ))}
                    </div>
                    
                    <div className="flex items-center gap-3 pl-3 sm:border-l border-black/[0.08] dark:border-white/[0.1]">
                        <div className="flex items-center gap-2">
                            <label className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">{t('timesheets.from')}:</label>
                            <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setActivePeriod('custom') }}
                                className="px-3 py-1.5 border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-xs bg-black/[0.03] dark:bg-white/[0.06] text-slate-800 dark:text-slate-100 focus:border-[var(--tenant-accent)] outline-none transition-all cursor-pointer tabular-nums" />
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="text-xs text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">{t('timesheets.to')}:</label>
                            <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setActivePeriod('custom') }}
                                className="px-3 py-1.5 border border-black/[0.08] dark:border-white/[0.12] rounded-xl text-xs bg-black/[0.03] dark:bg-white/[0.06] text-slate-800 dark:text-slate-100 focus:border-[var(--tenant-accent)] outline-none transition-all cursor-pointer tabular-nums" />
                        </div>
                    </div>
                </div>
            </div>

            {/* KPI Cards (Apple HIG Summary Tiles) */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5 mb-6">
                <KPICard label={t('timesheets.kpi.total_workers')} value={workers.length} icon={Users} tone="blue" />
                <KPICard label={t('timesheets.kpi.active_now')} value={activeCount} icon={Timer} tone="emerald" pulse={activeCount > 0} />
                <KPICard label={t('timesheets.kpi.on_break')} value={breakCount} icon={Coffee} tone="orange" />
                <KPICard label={t('timesheets.kpi.finished')} value={finishedCount} icon={CheckCircle} tone="slate" />
                <KPICard label={t('timesheets.kpi.hours_worked')} value={formatHours(totalWorked)} icon={Clock} tone="indigo" isText />
                <KPICard label={t('timesheets.kpi.break_hours')} value={formatHours(totalBreak)} icon={Coffee} tone="amber" isText />
            </div>

            {/* Missing Workers */}
            {!isRange && missingWorkers.length > 0 && (
                <div className="apple-card border-red-200/80 dark:border-red-500/30 mb-6 overflow-hidden">
                    <button
                        type="button"
                        onClick={() => setShowMissing(!showMissing)}
                        className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-red-500/[0.04] transition-colors"
                    >
                        <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 flex items-center justify-center">
                                <UserX className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <span className="text-sm font-semibold text-red-700 dark:text-red-300 tabular-nums">
                                Nepontați la {new Date(dateFrom).toLocaleDateString('ro-RO')} ({missingWorkers.length})
                            </span>
                        </div>
                        {showMissing ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                    </button>
                    {showMissing && (
                        <div className="border-t border-black/[0.06] dark:border-white/[0.08] px-5 py-4">
                            {(() => {
                                const grouped = missingWorkers.reduce((acc, w) => {
                                    const site = w.site_name || 'Fără șantier alocat';
                                    if (!acc[site]) acc[site] = [];
                                    acc[site].push(w);
                                    return acc;
                                }, {});
                                
                                return Object.entries(grouped).map(([site, workers]) => (
                                    <div key={site} className="mb-5 last:mb-0">
                                        <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3 ml-1">
                                            {site} ({workers.length})
                                        </h4>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                                            {workers.map(w => (
                                                <div key={w.worker_id} className="flex items-center gap-3 p-2.5 bg-red-50/80 dark:bg-red-950/30 border border-red-200/70 dark:border-red-800/40 rounded-2xl">
                                                    <AvatarImg path={w.avatar_path} name={w.worker_name} size="w-8 h-8" textSize="text-xs" />
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{w.worker_name}</p>
                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{w.employee_code}</p>
                                                    </div>
                                                    <span className="text-[10px] font-bold text-red-700 dark:text-red-200 bg-white dark:bg-red-900/60 px-2 py-0.5 rounded-lg border border-red-200 dark:border-red-700/50 shrink-0">
                                                        ABSENT
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ));
                            })()}
                        </div>
                    )}
                </div>
            )}

            {/* Site Photos */}
            {photos.length > 0 && (
                <div className="ui-card p-5 mb-6">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-3 flex items-center gap-2">
                        <Image className="w-4 h-4 tenant-text" aria-hidden="true" />
                        {t('timesheets.site_photos')} ({photos.length})
                    </h3>
                    <div className="grid grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
                        {photos.map(photo => (
                            <div key={photo.id} className="relative group aspect-square rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.12] cursor-pointer hover:shadow-md transition-shadow"
                                onClick={() => { setSelectedPhoto(photo); setShowPhotoModal(true) }}>
                                <img src={photo.photo_path?.startsWith('http') ? photo.photo_path : `${API_BASE}${photo.photo_path || ''}`} alt={photo.description || 'Poză'} className="w-full h-full object-cover" loading="lazy"
                                    onError={(e) => { e.target.style.display = 'none' }} />
                                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                                    <div className="absolute bottom-1.5 left-1.5 right-1.5">
                                        <p className="text-white text-[10px] font-medium truncate">{photo.uploader_name}</p>
                                        <p className="text-white/70 text-[9px]">{photo.site_name} • {photo.created_at ? new Date(photo.created_at).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit' }) : ''}</p>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Photo Modal */}
            {showPhotoModal && selectedPhoto && (
                <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[90] flex items-center justify-center p-4 overscroll-contain" onClick={() => setShowPhotoModal(false)}>
                    <div className="relative max-w-3xl w-full" onClick={e => e.stopPropagation()}>
                        <img src={selectedPhoto.photo_path?.startsWith('http') ? selectedPhoto.photo_path : `${API_BASE}${selectedPhoto.photo_path || ''}`} alt="" className="w-full rounded-[24px] max-h-[80vh] object-contain bg-black" />
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-6 rounded-b-[24px]">
                            <p className="text-white text-base font-medium">{selectedPhoto.uploader_name}</p>
                            <p className="text-white/70 text-sm">{selectedPhoto.site_name} • {selectedPhoto.created_at ? new Date(selectedPhoto.created_at).toLocaleString('ro-RO') : ''}</p>
                            {selectedPhoto.description && <p className="text-white/80 text-sm mt-1">{selectedPhoto.description}</p>}
                        </div>
                        <button type="button" aria-label="Închide" onClick={() => setShowPhotoModal(false)} className="absolute top-3 right-3 p-2 bg-black/50 text-white rounded-full hover:bg-black/70"><X className="w-5 h-5" aria-hidden="true" /></button>
                        {photos.length > 1 && (<>
                            <button type="button" aria-label="Anterior" onClick={() => { const i = photos.findIndex(p => p.id === selectedPhoto.id); setSelectedPhoto(photos[(i - 1 + photos.length) % photos.length]) }}
                                className="absolute left-3 top-1/2 -translate-y-1/2 p-2 bg-black/50 text-white rounded-full hover:bg-black/70"><ChevronLeft className="w-5 h-5" aria-hidden="true" /></button>
                            <button type="button" aria-label="Următor" onClick={() => { const i = photos.findIndex(p => p.id === selectedPhoto.id); setSelectedPhoto(photos[(i + 1) % photos.length]) }}
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-2 bg-black/50 text-white rounded-full hover:bg-black/70"><ChevronRight className="w-5 h-5" aria-hidden="true" /></button>
                        </>)}
                    </div>
                </div>
            )}
            
            {/* Search Filter & Summary */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-4">
                <div className="relative w-full max-w-sm">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
                    <input
                        type="text"
                        placeholder="Caută muncitor sau șantier..."
                        aria-label="Caută muncitor sau șantier"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-[#1c1c1e] border border-black/[0.08] dark:border-white/[0.12] rounded-full text-sm text-slate-900 dark:text-white focus:border-[var(--tenant-accent)] focus:ring-4 focus:ring-[var(--tenant-accent-soft)] outline-none shadow-sm transition-all"
                    />
                </div>
                {workers.length > 0 && (
                    <div className="flex items-center gap-4 ui-card px-4 py-2 rounded-full">
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {workers.length} {workers.length !== 1 ? 'muncitori' : 'muncitor'} • {activeCount} {activeCount !== 1 ? 'activi' : 'activ'} • {finishedCount} terminat{finishedCount !== 1 ? 'e' : ''}
                        </span>
                        <div className="w-px h-4 bg-black/10 dark:bg-white/15"></div>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">Total Ore: {formatHours(totalWorked)}</span>
                    </div>
                )}
            </div>

            {/* Workers Table */}
            <div className="ui-card overflow-hidden relative">
                <DataTable
                    columns={columns}
                    data={filteredWorkers}
                    loading={loading}
                    emptyText={t('timesheets.no_workers')}
                />

                {/* Activity Detail Popup */}
                {activityPopup && (
                    <>
                        <div className="fixed inset-0 z-[70]" onClick={() => setActivityPopup(null)} />
                        <div
                            className="fixed z-[80] ui-glass-popover rounded-2xl p-4 min-w-[280px] max-w-[360px]"
                            style={{
                                top: Math.min(activityPopup.anchorRect.bottom + 8, window.innerHeight - 250),
                                left: Math.min(activityPopup.anchorRect.left, window.innerWidth - 380),
                            }}
                        >
                            <div className="flex items-center justify-between mb-3">
                                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <Activity className="w-4 h-4 tenant-text" aria-hidden="true" />
                                    {t('dashboard.activities')} — {activityPopup.worker_name}
                                </h4>
                                <button type="button" aria-label="Închide" onClick={() => setActivityPopup(null)} className="p-1.5 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full">
                                    <X className="w-4 h-4 text-slate-400" aria-hidden="true" />
                                </button>
                            </div>
                            <div className="space-y-2">
                                {activityPopup.activities.map((a, i) => (
                                    <div key={i} className="ui-inset-card flex items-center justify-between px-3 py-2.5">
                                        <span className="text-sm text-slate-800 dark:text-slate-200 font-medium">{a.name}</span>
                                        <span className="text-sm font-bold tenant-text tabular-nums">{a.quantity} <span className="text-xs text-slate-400 font-normal">{a.unit_type}</span></span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Worker Detail Inspector Sheet (macOS Tahoe Floating Liquid Glass Drawer) */}
            {selectedWorker && (
                <div className="fixed inset-0 z-[80] flex justify-end p-2 sm:p-4 overscroll-contain">
                    <div className="fixed inset-0 ui-sheet-backdrop" onClick={closeWorkerDetail} />
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={workerDetail?.worker?.full_name || 'Detalii angajat'}
                        className="w-full max-w-lg ui-sheet overflow-y-auto overscroll-contain relative z-10 max-h-full motion-safe:animate-slide-in-right"
                    >
                        <div className="sticky top-0 z-20 ui-sheet-header px-5 py-3.5 flex items-center justify-between">
                            <button type="button" onClick={closeWorkerDetail} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm text-slate-700 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] font-medium transition-colors">
                                <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {t('common.back')}
                            </button>
                            <button type="button" aria-label="Închide" onClick={closeWorkerDetail} className="min-w-[32px] min-h-[32px] flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full transition-colors">
                                <X className="w-4 h-4 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                            </button>
                        </div>

                        {detailLoading ? (
                            <div className="flex items-center justify-center py-20"><Loader2 className="w-8 h-8 animate-spin tenant-text" /></div>
                        ) : workerDetail ? (
                            <div className="p-5 sm:p-6 space-y-5">
                                {/* Worker Profile */}
                                <div className="flex items-center gap-4">
                                    <AvatarImg path={workerDetail.worker.avatar_path} name={workerDetail.worker.full_name} size="w-16 h-16" textSize="text-xl" rounded="rounded-[18px]" />
                                    <div className="min-w-0">
                                        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white truncate">{workerDetail.worker.full_name}</h2>
                                        <p className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">{workerDetail.worker.employee_code} • {workerDetail.worker.role_name}</p>
                                        <span className={`inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${workerDetail.worker.is_active ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/12 text-red-700 dark:text-red-300'}`}>
                                            <span className={`w-1.5 h-1.5 rounded-full ${workerDetail.worker.is_active ? 'bg-emerald-500' : 'bg-red-500'}`} />
                                            {workerDetail.worker.is_active ? t('common.active') : t('common.inactive')}
                                        </span>
                                    </div>
                                </div>

                                {/* Personal Info */}
                                <div className="ui-inset-card p-4 space-y-2.5">
                                    <h3 className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.06em]">{t('timesheets.personal_info')}</h3>
                                    {workerDetail.worker.phone && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <Phone className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <a href={`tel:${workerDetail.worker.phone}`} className="tenant-text font-medium hover:underline tabular-nums">{workerDetail.worker.phone}</a>
                                        </div>
                                    )}
                                    {workerDetail.worker.email && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <Mail className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <a href={`mailto:${workerDetail.worker.email}`} className="tenant-text font-medium hover:underline truncate">{workerDetail.worker.email}</a>
                                        </div>
                                    )}
                                    {workerDetail.worker.address && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <MapPin className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <span className="text-slate-700 dark:text-slate-200">{workerDetail.worker.address}</span>
                                        </div>
                                    )}
                                    {workerDetail.worker.birth_date && workerDetail.worker.birth_date !== 'None' && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <Calendar className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <span className="text-slate-700 dark:text-slate-200 tabular-nums">{t('timesheets.birth_date')}: {new Date(workerDetail.worker.birth_date).toLocaleDateString('ro-RO', { timeZone: 'Europe/Berlin' })}</span>
                                        </div>
                                    )}
                                    {workerDetail.worker.cnp && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <FileText className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <span className="text-slate-700 dark:text-slate-200 tabular-nums">CNP: {workerDetail.worker.cnp}</span>
                                        </div>
                                    )}
                                </div>

                                {/* Summary Stats (True Neutral Inset Cards) */}
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="ui-inset-card p-4 text-center">
                                        <div className="text-2xl font-bold tenant-text tabular-nums">{workerDetail.summary.total_days}</div>
                                        <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">{t('timesheets.days_worked')}</div>
                                    </div>
                                    <div className="ui-inset-card p-4 text-center">
                                        <div className="text-2xl font-bold text-[var(--ui-label)] tabular-nums">{formatHours(workerDetail.summary.total_hours)}</div>
                                        <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">{t('timesheets.total_hours')}</div>
                                    </div>
                                </div>

                                {/* Timesheet History */}
                                <div>
                                    <h3 className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.06em] mb-3">{t('timesheets.history')}</h3>
                                    {workerDetail.history.length === 0 ? (
                                        <p className="text-sm text-slate-400 text-center py-4">{t('timesheets.no_records')}</p>
                                    ) : (
                                        <div className="space-y-2.5">
                                            {workerDetail.history.map((entry, i) => (
                                                <div key={i} className="ui-card p-3.5">
                                                    <div className="flex items-center justify-between mb-2">
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                                                {new Date(entry.date).toLocaleDateString('ro-RO', { timeZone: 'Europe/Berlin',  weekday: 'short', day: 'numeric', month: 'short' })}
                                                            </span>
                                                            <StatusBadge status={entry.status} />
                                                        </div>
                                                        <span className="text-sm font-bold tenant-text tabular-nums">{formatHours(entry.worked_hours)}</span>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                                        <span className="flex items-center gap-1"><Building2 className="w-3.5 h-3.5" aria-hidden="true" /> {entry.site_name}</span>
                                                        {entry.check_in && (
                                                            <span className="flex items-center gap-1">
                                                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                                                {new Date(entry.check_in).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit' })}
                                                                {entry.check_out && ` - ${new Date(entry.check_out).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit' })}`}
                                                            </span>
                                                        )}
                                                        {entry.break_hours > 0 && <span className="text-orange-600 dark:text-orange-400 font-medium">{formatHours(entry.break_hours)}</span>}
                                                    </div>
                                                    {entry.activities.length > 0 && (
                                                        <div className="flex flex-wrap gap-1.5 mt-2.5">
                                                            {entry.activities.map((a, j) => (
                                                                <span key={j} className="text-[11px] tenant-badge px-2 py-0.5 rounded-lg font-medium">
                                                                    {a.name}: {a.quantity} {a.unit_type}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center justify-center py-20 text-slate-400"><p>{t('common.errors.load_failed')}</p></div>
                        )}
                    </div>
                </div>
            )}

            <style>{`
                @keyframes slideInRight { from { transform: translateX(100%); opacity: 0.6; } to { transform: translateX(0); opacity: 1; } }
                @media (prefers-reduced-motion: no-preference) {
                    .animate-slide-in-right { animation: slideInRight 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
                }
            `}</style>
        </div>
    )
}

/* ─── Shared Components ─── */

function AvatarImg({ path, name, size = 'w-10 h-12', textSize = 'text-sm', rounded = 'rounded-2xl' }) {
    if (path) {
        return (
            <div className={`shrink-0 group flex items-center justify-center`}>
                <img 
                    src={path.startsWith('http') ? path : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${path}`} 
                    alt="" 
                    className={`${size} ${rounded} object-cover object-[center_20%] ring-1 ring-black/10 dark:ring-white/15 shrink-0`} 
                    onError={(e) => { e.target.style.display = 'none'; e.target.nextElementSibling.style.display = 'flex' }} 
                />
                <div className={`${size} ${rounded} bg-slate-100 dark:bg-white/10 items-center justify-center font-bold ${textSize} text-slate-500 shrink-0 hidden`}>
                    {name?.substring(0, 2).toUpperCase() || 'W'}
                </div>
            </div>
        )
    }
    return (
        <div className={`${size} ${rounded} bg-slate-100 dark:bg-white/10 flex items-center justify-center font-bold ${textSize} text-slate-500 shrink-0`}>
            {name?.substring(0, 2).toUpperCase() || 'W'}
        </div>
    )
}

function KPICard({ label, value, icon: Icon, tone = 'blue', pulse, isText }) {
    const toneStyles = {
        blue: 'tenant-soft tenant-text',
        emerald: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/18 dark:text-emerald-400',
        orange: 'bg-orange-500/12 text-orange-600 dark:bg-orange-400/18 dark:text-orange-400',
        slate: 'bg-slate-500/12 text-slate-600 dark:bg-slate-400/18 dark:text-slate-300',
        indigo: 'bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/18 dark:text-indigo-400',
        amber: 'bg-amber-500/12 text-amber-600 dark:bg-amber-400/18 dark:text-amber-400',
    }
    return (
        <div className="ui-card p-4 min-w-0 transition-all duration-200 hover:shadow-md">
            <div className="flex items-center justify-between mb-2.5">
                <div className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${toneStyles[tone] || toneStyles.blue}`}>
                    <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                </div>
                {pulse && <span className="w-2 h-2 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20 animate-pulse" />}
            </div>
            <div className={`${isText ? 'text-xl sm:text-[22px]' : 'text-2xl sm:text-[26px]'} font-bold tracking-tight text-slate-900 dark:text-white tabular-nums truncate`}>{value}</div>
            <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">{label}</div>
        </div>
    )
}

function StatusBadge({ status, is_on_break }) {
    const { t } = useTranslation()
    if (status === 'pauză' || is_on_break) {
        return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-orange-100 text-orange-700 border border-orange-200"><Coffee className="w-3 h-3" /> {t('timesheets.status.break')}</span>
    }
    if (status === 'terminat') {
        return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200"><CheckCircle className="w-3 h-3" /> {t('timesheets.status.finished')}</span>
    }
    return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-700 border border-green-200"><span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> {t('timesheets.status.working')}</span>
}
