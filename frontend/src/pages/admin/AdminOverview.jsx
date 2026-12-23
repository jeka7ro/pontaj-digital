import { useState, useEffect, useRef, useCallback } from 'react'
import api from '../../lib/api'
import {
    Users, Building2, Clock, CheckCircle, TrendingUp, Calendar, BarChart3, Activity,
    Loader2, Coffee, MapPin, RefreshCw, Timer, Trophy, AlertTriangle, Zap,
    ArrowUpRight, ArrowDownRight, ChevronLeft, ChevronRight, Eye, ShieldAlert, WifiOff,
    X, Phone, Mail, FileText, ArrowLeft, Package
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import SiteMap from '../../components/SiteMap'
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
    AreaChart, Area, PieChart, Pie, Cell, Legend, ComposedChart, Line
} from 'recharts'
import DataTable from '../../components/DataTable'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/api', '') || ''

export default function AdminOverview() {
    const navigate = useNavigate()
    const { t } = useTranslation()
    const [stats, setStats] = useState({ total_users: 0, total_sites: 0, pending: 0, total_hours_week: 0 })
    const [chartData, setChartData] = useState({ daily: [], hourly: [], activities: [], sites: [] })
    const [statsLoading, setStatsLoading] = useState(true)
    const [chartLoading, setChartLoading] = useState(true)
    const [activeWorkers, setActiveWorkers] = useState([])
    const [missingWorkers, setMissingWorkers] = useState([])
    const [fleetAlerts, setFleetAlerts] = useState([])
    const [sesizari, setSesizari] = useState([])       // cereri de material pending
    const [necesar, setNecesar] = useState([])         // cereri neîndeplinite / în așteptare
    const [livrat, setLivrat] = useState([])           // cereri finalizate / livrate
    const [complaints, setComplaints] = useState([])   // sesizari reale de la muncitori
    const [workersLoading, setWorkersLoading] = useState(true)
    const [lastRefresh, setLastRefresh] = useState(null)
    const refreshTimer = useRef(null)

    // Worker detail drawer
    const [selectedWorker, setSelectedWorker] = useState(null)
    const [workerDetail, setWorkerDetail] = useState(null)
    const [detailLoading, setDetailLoading] = useState(false)
    const [activityPopup, setActivityPopup] = useState(null)

    // Global Site Filter
    const [globalSiteFilter, setGlobalSiteFilter] = useState(null)
    const [isInitialLoad, setIsInitialLoad] = useState(true)
    const [chartPeriod, setChartPeriod] = useState('auto') // 'auto' | 'week' | 'month'
    const [chartOffset, setChartOffset] = useState(0) // <= 0
    const skipNextChartFetchRef = useRef(false)

    // Live clock — use ref to avoid re-rendering charts every second
    const nowRef = useRef(Date.now())
    const [clockTick, setClockTick] = useState(0)

    // Dark mode detection for Recharts (which uses inline styles, not Tailwind)
    const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'))
    useEffect(() => {
        const obs = new MutationObserver(() => {
            setIsDark(document.documentElement.classList.contains('dark'))
        })
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
        return () => obs.disconnect()
    }, [])
    useEffect(() => {
        const t = setInterval(() => {
            nowRef.current = Date.now()
            setClockTick(c => c + 1)
        }, 10000) // update every 10s instead of 1s
        return () => clearInterval(t)
    }, [])

    const getLiveHours = (w) => {
        if (w.status === 'terminat' || !w.check_in_time) return w.worked_hours || 0
        if (w.gps_lost || w.status === 'gps_pierdut') return w.worked_hours || 0
        const checkin = new Date(w.check_in_time).getTime()
        let elapsed = (nowRef.current - checkin) / 3600000
        let breakH = w.break_hours || 0
        return Math.max(0, elapsed - breakH)
    }

    useEffect(() => {
        // Fire all requests in parallel — dashboard shows immediately, each section fills in
        fetchStats()
        fetchActiveWorkers()
        fetchFleetAlerts()
        fetchSesizariNecesar()
        fetchComplaints()

        if (refreshTimer.current) clearInterval(refreshTimer.current)
        refreshTimer.current = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return
            fetchStats(true)
            fetchActiveWorkers(true)
            fetchChartData(true)
            fetchFleetAlerts()
            fetchSesizariNecesar()
            fetchComplaints()
        }, 45000)

        return () => clearInterval(refreshTimer.current)
    }, [globalSiteFilter])

    const chartAbortRef = useRef(null)

    useEffect(() => {
        if (skipNextChartFetchRef.current) {
            skipNextChartFetchRef.current = false
            return
        }
        const ac = new AbortController()
        if (chartAbortRef.current) chartAbortRef.current.abort()
        chartAbortRef.current = ac
        fetchChartData(false, ac.signal)
        return () => ac.abort()
    }, [globalSiteFilter, chartPeriod, chartOffset])

    const fetchStats = async (isBackground = false) => {
        if (!isBackground) setStatsLoading(true)
        try {
            const url = globalSiteFilter ? `/admin/timesheets/stats?site_id=${globalSiteFilter}` : '/admin/timesheets/stats'
            const res = await api.get(url)
            const tsStats = res.data || {}
            setStats({
                total_users: tsStats.total_users || 0,
                total_sites: tsStats.total_sites || 0,
                pending: tsStats.pending || 0,
                total_hours_week: tsStats.total_hours_week || 0,
            })
        } catch (e) { console.error(e) }
        finally { setStatsLoading(false) }
    }

    const fetchChartData = async (isBackground = false, signal = undefined) => {
        if (!isBackground) setChartLoading(true)
        try {
            const params = new URLSearchParams({
                period: chartPeriod,
                offset: String(chartOffset),
            })
            if (globalSiteFilter) params.set('site_id', globalSiteFilter)
            const res = await api.get(`/admin/dashboard-stats?${params.toString()}`, signal ? { signal } : undefined)
            const payload = res.data || {}
            setChartData(payload)
            if (chartPeriod === 'auto' && payload.period && (payload.period !== 'auto' || (payload.offset ?? 0) !== chartOffset)) {
                skipNextChartFetchRef.current = true
                setChartPeriod(payload.period)
                setChartOffset(payload.offset ?? 0)
            }
        } catch (e) {
            if (e?.name !== 'CanceledError' && e?.code !== 'ERR_CANCELED') console.error(e)
        } finally {
            setChartLoading(false)
        }
    }

    const fetchFleetAlerts = async () => {
        try {
            const res = await api.get('/admin/vehicles/expiring-documents')
            setFleetAlerts(res.data)
        } catch (e) { console.error(e) }
    }

    const fetchSesizariNecesar = async () => {
        try {
            const res = await api.get('/admin/material-requests/')
            const all = res.data || []
            setSesizari(all.filter(r => r.status === 'pending' || r.status === 'submitted'))
            setNecesar(all.filter(r => r.status === 'approved' || r.status === 'in_progress'))
            setLivrat(all.filter(r => r.status === 'completed' || r.status === 'delivered').slice(0, 10))
        } catch (e) { console.error('[NECESAR]', e?.response?.status, e?.message) }
    }

    const fetchComplaints = async () => {
        try {
            const res = await api.get('/admin/complaints/')
            const all = res.data || []
            setComplaints(all.filter(c => c.status === 'open' || c.status === 'in_review'))
        } catch (e) { console.error('[COMPLAINTS]', e) }
    }

    const fetchActiveWorkers = async (isBackground = false) => {
        try {
            if (!isBackground) setWorkersLoading(true)
            const url = globalSiteFilter ? `/admin/timesheets/active-workers?site_id=${globalSiteFilter}` : '/admin/timesheets/active-workers'
            const res = await api.get(url)
            setActiveWorkers(res.data.active_workers || [])
            setMissingWorkers(res.data.missing_workers || [])
            setLastRefresh(new Date())
        } catch (e) { console.error(e) }
        finally { setWorkersLoading(false) }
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

    const formatTime = (hours) => {
        if (!hours || hours <= 0) return '0h 00m'
        const h = Math.floor(hours)
        const m = Math.round((hours - h) * 60)
        return `${h}h ${String(m).padStart(2, '0')}m`
    }

    const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316']

    const isWorking = (w) => w.status === 'activ' || w.status === 'gps_pierdut' || w.status === 'outside_geofence'
    const isOnBreak = (w) => w.status === 'pauză' || w.is_on_break
    const isDone = (w) => w.status === 'terminat'

    const activeCount = activeWorkers.filter(w => isWorking(w) && !isOnBreak(w)).length
    const breakCount = activeWorkers.filter(w => isOnBreak(w)).length
    const finishedCount = activeWorkers.filter(w => isDone(w)).length
    const totalHoursToday = activeWorkers.reduce((sum, w) => sum + getLiveHours(w), 0)

    // Compute top performers
    const topPerformers = [...activeWorkers]
        .map(w => ({ ...w, live_hours: getLiveHours(w) }))
        .sort((a, b) => b.live_hours - a.live_hours)
        .slice(0, 5)

    // Site distribution — live
    const siteDistribution = {}
    activeWorkers.forEach(w => {
        const site = w.site_name || 'Necunoscut'
        if (!siteDistribution[site]) siteDistribution[site] = { name: site, total: 0, active: 0, onBreak: 0, done: 0 }
        siteDistribution[site].total++
        if (isOnBreak(w)) siteDistribution[site].onBreak++
        else if (isWorking(w)) siteDistribution[site].active++
        else siteDistribution[site].done++
    })
    const siteList = Object.values(siteDistribution)

    // Period comparison & unified period displays (7 Zile / Lună, with auto-fallback when today/week is empty)
    const activePeriodMode = chartPeriod === 'auto' ? (chartData.period || 'month') : chartPeriod
    const daily = chartData.daily || []
    const periodTotalHours = Number(chartData.total_hours ?? daily.reduce((s, d) => s + (d.hours || 0), 0))
    const weekChange = Number(chartData.change_pct ?? 0)
    const periodBadgeText = chartData.period_label || (activePeriodMode === 'month' ? 'Lună curentă' : '7 Zile')
    const displayedPerformers = topPerformers.length > 0
        ? topPerformers.map((w) => ({ ...w, display_hours: formatTime(w.live_hours), is_live: w.status !== 'terminat' && !w.gps_lost && w.status !== 'gps_pierdut' }))
        : (chartData.top_performers || []).map((w) => ({ ...w, display_hours: `${w.hours}h`, is_live: false }))
    const periodSites = chartData.sites || []

    // Workers who checked in late (after 8:30 AM)
    const lateArrivals = activeWorkers.filter(w => {
        if (!w.check_in_time) return false
        const checkin = new Date(w.check_in_time)
        return checkin.getHours() > 8 || (checkin.getHours() === 8 && checkin.getMinutes() > 30)
    })

    const tooltipStyle = {
        borderRadius: '12px',
        border: isDark ? '1px solid #36363A' : '1px solid #E5E5EA',
        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
        color: isDark ? '#F5F5F7' : '#1D1D1F',
    }
    const gridStroke = isDark ? '#2E2E32' : '#EBEBED'
    const axisTickColor = isDark ? '#9E9EA4' : '#636366'

    return (
        <div className="w-full min-h-full">
            {/* Subtle loading bar at very top */}
            {(statsLoading || workersLoading) && (
                <div className="fixed top-0 left-0 right-0 z-[999] h-1 overflow-hidden" style={{ backgroundColor: 'var(--tenant-accent-soft)' }}>
                    <div className="h-full" style={{ width: '40%', animation: 'moveRight 1.5s linear infinite', background: 'var(--tenant-accent-gradient)' }} />
                </div>
            )}

            {/* Page Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                        {t('dashboard.title')}
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                        {new Date().toLocaleDateString('ro-RO', { timeZone: 'Europe/Berlin', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                        <span className="ml-2 text-slate-400">•</span>
                        <span className="ml-2 tabular-nums text-xs font-semibold tenant-text">
                            {new Date(nowRef.current).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin' })} <span className="text-slate-500 dark:text-slate-400 font-medium ml-1">(Ora Germaniei)</span>
                        </span>
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                    <div className="ui-segmented" role="group" aria-label="Interval global Tablou de Bord">
                        <button
                            type="button"
                            onClick={() => { setChartPeriod('week'); setChartOffset(0) }}
                            className={`ui-segment ${activePeriodMode === 'week' ? 'ui-segment-active' : ''}`}
                        >
                            7 Zile
                        </button>
                        <button
                            type="button"
                            onClick={() => { setChartPeriod('month'); setChartOffset(0) }}
                            className={`ui-segment ${activePeriodMode === 'month' ? 'ui-segment-active' : ''}`}
                        >
                            Lună
                        </button>
                    </div>
                    <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[var(--ui-surface)] border border-[var(--ui-separator-strong)] shadow-sm">
                        <button
                            type="button"
                            aria-label={activePeriodMode === 'month' ? 'Luna anterioară' : 'Săptămâna anterioară'}
                            onClick={() => {
                                if (chartPeriod === 'auto') setChartPeriod(activePeriodMode)
                                setChartOffset((o) => o - 1)
                            }}
                            className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-[var(--ui-label)] transition-colors"
                        >
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <span className="px-2 text-xs font-semibold tabular-nums text-[var(--ui-label)] whitespace-nowrap min-w-[116px] text-center">
                            {chartLoading ? '...' : periodBadgeText}
                        </span>
                        <button
                            type="button"
                            aria-label={activePeriodMode === 'month' ? 'Luna următoare' : 'Săptămâna următoare'}
                            disabled={chartOffset >= 0}
                            onClick={() => {
                                if (chartPeriod === 'auto') setChartPeriod(activePeriodMode)
                                setChartOffset((o) => Math.min(0, o + 1))
                            }}
                            className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-[var(--ui-label)] transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                    {lastRefresh && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums hidden xl:inline">
                            {t('admin.updated_at')}: {lastRefresh.toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </span>
                    )}
                    <button
                        type="button"
                        aria-label="Reîmprospătează datele"
                        onClick={() => { fetchStats(true); fetchChartData(true); fetchActiveWorkers(true) }}
                        className="min-w-[36px] min-h-[36px] p-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.08] rounded-full transition-colors border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1c1c1e] shadow-sm"
                    >
                        <RefreshCw className="w-4 h-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                    </button>
                </div>
            </div>

            {/* KPI Row (Apple HIG Summary Tiles) */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5 mb-6">
                {statsLoading ? (
                    Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-[104px] rounded-[20px] bg-black/[0.05] dark:bg-white/[0.06] animate-pulse" />
                    ))
                ) : (
                    <>
                        <KPICard label={t('dashboard.employees')} value={stats.total_users} icon={Users} tone="blue" onClick={() => navigate('/admin/users')} />
                        <KPICard label={t('dashboard.sites')} value={stats.total_sites} icon={Building2} tone="indigo" onClick={() => navigate('/admin/sites')} />
                        <KPICard label={t('dashboard.working_now')} value={activeCount} icon={Timer} tone="emerald" pulse={activeCount > 0} onClick={() => document.getElementById('live-workers-table')?.scrollIntoView({ behavior: 'smooth' })} />
                        <KPICard label={t('dashboard.on_break')} value={breakCount} icon={Coffee} tone="orange" onClick={() => document.getElementById('live-workers-table')?.scrollIntoView({ behavior: 'smooth' })} />
                        <KPICard label={t('dashboard.hours_today')} value={formatTime(totalHoursToday)} icon={Clock} tone="sky" isText pulse onClick={() => document.getElementById('live-workers-table')?.scrollIntoView({ behavior: 'smooth' })} />
                        <KPICard
                            label={activePeriodMode === 'month' ? `Ore · ${periodBadgeText}` : t('dashboard.hours_week')}
                            value={formatTime(periodTotalHours > 0 ? periodTotalHours : stats.total_hours_week)}
                            icon={TrendingUp}
                            tone="violet"
                            isText
                            onClick={() => navigate('/admin/reports')}
                        />
                    </>
                )}
            </div>

            {/* Live Site Map — full width below KPIs */}
            <div className="mb-6">
                <SiteMap selectedSiteId={globalSiteFilter} workers={activeWorkers} onSiteSelect={setGlobalSiteFilter} onWorkerSelect={openWorkerDetail} />
            </div>

            {/* Row 2: Weekly Comparison + Live Sites */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6 items-start">
                {/* Weekly / Monthly Hours Chart — takes 2 cols */}
                <div className="lg:col-span-2 ui-card p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                                <BarChart3 className="w-4 h-4 tenant-text shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                    Ore Lucrate — {periodBadgeText}
                                </span>
                                <span className="text-xs font-semibold tenant-text tabular-nums shrink-0">
                                    ({periodTotalHours.toFixed(1)}h)
                                </span>
                            </h3>
                        </div>
                        <span className={`text-xs font-semibold flex items-center gap-0.5 tabular-nums ${weekChange >= 0 ? 'text-green-600 dark:text-emerald-400' : 'text-red-500'}`}>
                            {weekChange >= 0 ? <ArrowUpRight className="w-3 h-3" aria-hidden="true" /> : <ArrowDownRight className="w-3 h-3" aria-hidden="true" />}
                            {Math.abs(weekChange).toFixed(0)}% {activePeriodMode === 'month' ? 'vs luna trecută' : t('dashboard.vs_last_week')}
                        </span>
                    </div>
                    <div style={{ width: '100%', height: 250 }}>
                        <ResponsiveContainer>
                            <ComposedChart data={daily} maxBarSize={activePeriodMode === 'month' ? 14 : 36}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                                <XAxis dataKey="date" interval={activePeriodMode === 'month' ? 2 : 0} tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} />
                                <YAxis yAxisId="left" tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} unit="h" />
                                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} unit="" hide />
                                <Tooltip
                                    contentStyle={tooltipStyle}
                                    formatter={(value, name) => [name === 'hours' ? `${value}h` : value, name === 'hours' ? 'Ore' : 'Muncitori']}
                                    labelFormatter={(label) => `Data: ${label} — click pentru detalii`}
                                />
                                <defs>
                                    <linearGradient id="tenantBarGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="var(--tenant-accent)" stopOpacity={0.95} />
                                        <stop offset="100%" stopColor="var(--tenant-accent)" stopOpacity={0.62} />
                                    </linearGradient>
                                </defs>
                                <Bar
                                    yAxisId="left"
                                    dataKey="hours"
                                    fill="url(#tenantBarGrad)"
                                    radius={[6, 6, 0, 0]}
                                    cursor="pointer"
                                    onClick={(data) => {
                                        if (data?.iso_date) {
                                            navigate(`/admin/reports?date=${data.iso_date}`)
                                            return
                                        }
                                        if (!data?.date) return
                                        const [dd, mm] = data.date.split('/')
                                        const year = new Date().getFullYear()
                                        const isoDate = `${year}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`
                                        navigate(`/admin/reports?date=${isoDate}`)
                                    }}
                                />
                                <Line yAxisId="left" type="monotone" dataKey="workers" stroke="#f59e0b" strokeWidth={2.5} dot={{ fill: '#f59e0b', r: activePeriodMode === 'month' ? 2.5 : 4 }} activeDot={{ r: 6 }} />
                            </ComposedChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="flex items-center gap-6 mt-2 px-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <div className="w-3 h-3 rounded" style={{ background: 'var(--tenant-accent-gradient)' }} /> {t('dashboard.hours_worked')}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <div className="w-3 h-0.5 bg-amber-500 rounded" style={{ width: 16 }} /> {t('dashboard.workers')}
                        </div>
                    </div>
                </div>

                {/* Live / Period Site List — same height as chart card */}
                <div className="ui-card p-5 flex flex-col" style={{ height: '360px' }}>
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2 shrink-0 truncate">
                        <MapPin className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                            {siteList.length > 0 ? t('dashboard.live_sites') : `Șantiere — ${periodBadgeText}`}
                        </span>
                    </h3>
                    {siteList.length > 0 ? (
                        <div className="space-y-3 overflow-y-auto flex-1 pr-0.5">
                            {siteList.sort((a, b) => b.total - a.total).map(site => (
                                <div key={site.name} className="ui-inset-card p-3 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate flex-1">{site.name}</span>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#1c1c1e] px-2 py-0.5 rounded-full border border-black/[0.08] dark:border-white/[0.1] tabular-nums">{site.total}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {site.active > 0 && (
                                            <span className="flex items-center gap-1 text-[11px] font-semibold text-green-700 dark:text-emerald-300 bg-green-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full tabular-nums">
                                                <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
                                                {site.active} activ{site.active > 1 ? 'i' : ''}
                                            </span>
                                        )}
                                        {site.onBreak > 0 && (
                                            <span className="flex items-center gap-1 text-[11px] font-semibold text-orange-700 dark:text-orange-300 bg-orange-100 dark:bg-orange-950/60 px-2 py-0.5 rounded-full tabular-nums">
                                                <Coffee className="w-3 h-3" aria-hidden="true" /> {site.onBreak}
                                            </span>
                                        )}
                                        {site.done > 0 && (
                                            <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-300 bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 rounded-full tabular-nums">
                                                <CheckCircle className="w-3 h-3" aria-hidden="true" /> {site.done}
                                            </span>
                                        )}
                                    </div>
                                    <div className="mt-2 h-1.5 bg-black/[0.07] dark:bg-white/[0.08] rounded-full overflow-hidden flex">
                                        {site.active > 0 && <div className="bg-green-500 h-full transition-all" style={{ width: `${(site.active / site.total) * 100}%` }} />}
                                        {site.onBreak > 0 && <div className="bg-orange-400 h-full transition-all" style={{ width: `${(site.onBreak / site.total) * 100}%` }} />}
                                        {site.done > 0 && <div className="bg-slate-400 h-full transition-all" style={{ width: `${(site.done / site.total) * 100}%` }} />}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : periodSites.length === 0 ? (
                        <div className="flex items-center justify-center flex-1 text-slate-400 text-sm">
                            <div className="text-center">
                                <Building2 className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                                <p>Nicio activitate în această perioadă</p>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3 overflow-y-auto flex-1 pr-0.5">
                            {(() => {
                                const maxSiteHrs = Math.max(1, ...periodSites.map((s) => s.hours || 0))
                                return periodSites.map((site) => (
                                    <div key={site.name} className="ui-inset-card p-3 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors">
                                        <div className="flex items-center justify-between gap-2 mb-1.5">
                                            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate flex-1">{site.name}</span>
                                            <span className="text-xs font-bold tenant-text tabular-nums shrink-0">{site.hours}h</span>
                                        </div>
                                        <div className="flex items-center justify-between text-[11px] text-[var(--ui-label-secondary)] mb-1.5 tabular-nums">
                                            <span>{site.workers} muncitori</span>
                                        </div>
                                        <div className="h-1.5 bg-black/[0.07] dark:bg-white/[0.08] rounded-full overflow-hidden">
                                            <div className="h-full rounded-full transition-all" style={{ width: `${(site.hours / maxSiteHrs) * 100}%`, background: 'var(--tenant-accent-gradient)' }} />
                                        </div>
                                    </div>
                                ))
                            })()}
                        </div>
                    )}
                </div>
            </div>

            {/* Row 3: Hourly Chart + Top Performers + Alerts/Production + Missing */}
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
                {/* Hourly Activity */}
                <div className="ui-card p-5 flex flex-col">
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2 shrink-0 truncate">
                        <Activity className="w-4 h-4 text-green-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                            {chartData.hourly_is_today ? t('dashboard.hourly_activity') : `Activitate pe Ore — ${periodBadgeText}`}
                        </span>
                    </h3>
                    <div className="flex-1 min-h-[180px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartData.hourly || []}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                                <XAxis dataKey="hour" tick={{ fontSize: 10, fill: axisTickColor }} axisLine={false} tickLine={false} />
                                <YAxis tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} allowDecimals={false} />
                                <Tooltip
                                    contentStyle={tooltipStyle}
                                    formatter={(value) => [value, t('dashboard.workers')]}
                                />
                                <defs>
                                    <linearGradient id="greenGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.35} />
                                        <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
                                    </linearGradient>
                                </defs>
                                <Area type="monotone" dataKey="workers" stroke="#10b981" strokeWidth={2.5} fill="url(#greenGrad)" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Top Performers & Late Arrivals */}
                <div className="ui-card p-5 flex flex-col max-h-[500px] overflow-y-auto custom-scrollbar">
                    <div className="flex-1">
                        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2 shrink-0 truncate">
                            <Trophy className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                                {topPerformers.length > 0 ? t('dashboard.top_performers_today') : `Top Performanți — ${periodBadgeText}`}
                            </span>
                        </h3>
                        {displayedPerformers.length === 0 ? (
                            <div className="flex items-center justify-center py-4 text-slate-400 text-sm">
                                <p>Nicio activitate în această perioadă</p>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {displayedPerformers.map((w, idx) => (
                                    <div key={w.worker_id} className="flex items-center gap-2.5 p-2 rounded-2xl hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors">
                                        <div className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold tabular-nums ${idx === 0 ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-200' :
                                            idx === 1 ? 'bg-slate-200 text-slate-700 dark:bg-white/15 dark:text-slate-200' :
                                                idx === 2 ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-200' :
                                                    'bg-black/[0.05] text-slate-500 dark:bg-white/[0.08] dark:text-slate-300'
                                            }`}>
                                            {`#${idx + 1}`}
                                        </div>
                                        <AvatarImg path={w.avatar_path} name={w.worker_name} size="w-8 h-8" />
                                        <div className="flex-1 min-w-0">
                                            <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 truncate">{w.worker_name}</p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{w.site_name}</p>
                                        </div>
                                        <div className="text-right shrink-0 whitespace-nowrap">
                                            <span className="text-[13px] font-bold tenant-text tabular-nums">{w.display_hours}</span>
                                            {w.is_live && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {lateArrivals.length > 0 && <div className="border-t border-[var(--ui-separator)] my-4" />}

                    {/* Late Arrivals */}
                    {lateArrivals.length > 0 && (
                        <div>
                            <h3 className="text-sm font-bold text-amber-700 dark:text-amber-400 mb-3 flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                                {t('dashboard.late_arrivals')} ({lateArrivals.length})
                            </h3>
                            <div className="space-y-2">
                                {lateArrivals.slice(0, 4).map(w => (
                                    <div key={w.worker_id} className="flex items-center gap-2.5 text-sm p-2.5 bg-amber-50/90 dark:bg-amber-900/20 border border-amber-200/70 dark:border-amber-800/40 rounded-2xl">
                                        <AvatarImg path={w.avatar_path} name={w.worker_name} size="w-6 h-6" textSize="text-[10px]" />
                                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate flex-1">{w.worker_name}</span>
                                        <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200 bg-white dark:bg-amber-950 px-2.5 py-0.5 rounded-lg shadow-sm tabular-nums">
                                            {new Date(w.check_in_time).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Alerts + Production */}
                <div className="ui-card p-5 flex flex-col gap-5 max-h-[500px] overflow-y-auto custom-scrollbar">
                    {fleetAlerts.length > 0 && (
                        <div>
                            <h3 className="text-sm font-bold text-red-600 dark:text-red-400 mb-3 flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                                Alerte Flotă (Documente)
                            </h3>
                            <div className="space-y-2.5">
                                {fleetAlerts.map((a, i) => {
                                    const isExpired = a.status === 'expired'
                                    return (
                                        <div key={i} className={`flex flex-col gap-1.5 text-sm p-3.5 rounded-2xl border transition-colors ${isExpired ? 'bg-red-50/90 dark:bg-red-950/30 border-red-200/80 dark:border-red-800/40' : 'bg-orange-50/90 dark:bg-orange-950/30 border-orange-200/80 dark:border-orange-800/40'}`}>
                                            <div className="flex flex-wrap justify-between items-center gap-1.5 min-w-0">
                                                <span className="font-bold text-slate-900 dark:text-white break-words min-w-0" title={a.document_name}>{a.document_name}</span>
                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg uppercase shrink-0 tabular-nums ${isExpired ? 'bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-200' : 'bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200'}`}>
                                                    {isExpired ? 'Expirat' : `Expiră în ${a.days_left} zile`}
                                                </span>
                                            </div>
                                            <div className="text-xs text-slate-600 dark:text-slate-300 font-medium truncate">
                                                {a.vehicle_name} ({a.registration})
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                            {(chartData.activities || []).length > 0 && <div className="border-t border-[var(--ui-separator)] mt-4" />}
                        </div>
                    )}

                    {(chartData.activities || []).length > 0 ? (
                        <div className="flex-1">
                            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-3 flex items-center gap-2 truncate">
                                <Zap className="w-4 h-4 text-violet-500 shrink-0" aria-hidden="true" />
                                <span className="truncate">Producție — {periodBadgeText}</span>
                            </h3>
                            <div className="space-y-2 overflow-y-auto">
                                {(chartData.activities || []).slice(0, 8).map((act, i) => (
                                    <div key={i} className="ui-inset-card flex items-center justify-between px-3.5 py-2.5">
                                        <span className="text-sm text-slate-700 dark:text-slate-300 truncate mr-2">{act.name}</span>
                                        <span className="text-sm font-bold text-violet-600 dark:text-violet-400 tabular-nums shrink-0">
                                            {act.quantity} <span className="text-xs text-slate-400 font-normal">{act.unit_type}</span>
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : fleetAlerts.length === 0 && (
                        <div className="flex items-center justify-center flex-1 text-center">
                            <div>
                                <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto mb-2" aria-hidden="true" />
                                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t('dashboard.all_ok')}</p>
                                <p className="text-xs text-slate-400 mt-1">{t('dashboard.no_alerts')}</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Missing Workers Dedicated Card */}
                <div className="ui-card p-5 flex flex-col max-h-[500px] overflow-y-auto custom-scrollbar">
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2 shrink-0">
                        <AlertTriangle className="w-4 h-4 text-red-500" aria-hidden="true" />
                        Nepontați Azi ({missingWorkers.length})
                    </h3>

                    {missingWorkers.length === 0 ? (
                        <div className="flex items-center justify-center flex-1 text-center">
                            <div>
                                <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto mb-2" aria-hidden="true" />
                                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">Toți sunt prezenți</p>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {missingWorkers.map(w => (
                                <div key={w.worker_id} className="flex items-center gap-2 text-sm p-2.5 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-xl">
                                    <AvatarImg path={w.avatar_path} name={w.worker_name} size="w-7 h-7" textSize="text-[10px]" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{w.worker_name}</p>
                                    </div>
                                    <span className="text-[10px] font-bold text-red-600 dark:text-red-300 bg-white dark:bg-red-950 px-2 py-0.5 rounded-full shadow-sm border border-red-200 dark:border-red-800 shrink-0">
                                        ABSENT
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Site Distribution Pie + Workers per Day */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                <div className="ui-card p-5">
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2 truncate">
                        <MapPin className="w-4 h-4 text-orange-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">Distribuție pe Șantiere — {periodBadgeText}</span>
                    </h3>
                    {(chartData.sites || []).length > 0 ? (
                        <div style={{ width: '100%', height: 220 }}>
                            <ResponsiveContainer>
                                <PieChart>
                                    <Pie
                                        data={chartData.sites || []}
                                        dataKey="workers"
                                        nameKey="name"
                                        cx="50%"
                                        cy="50%"
                                        outerRadius={85}
                                        innerRadius={50}
                                        paddingAngle={3}
                                    >
                                        {(chartData.sites || []).map((_, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                        ))}
                                    </Pie>
                                    <Tooltip contentStyle={tooltipStyle} />
                                    <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '12px' }} />
                                </PieChart>
                            </ResponsiveContainer>
                        </div>
                    ) : (
                        <div className="flex items-center justify-center h-48 text-slate-400 text-sm">
                            <div className="text-center">
                                <Building2 className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                                <p>Nicio activitate în această perioadă</p>
                            </div>
                        </div>
                    )}
                </div>

                <div className="ui-card p-5">
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2 truncate">
                        <Users className="w-4 h-4 text-violet-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">Muncitori pe Zi — {periodBadgeText}</span>
                    </h3>
                    <div style={{ width: '100%', height: 220 }}>
                        <ResponsiveContainer>
                            <BarChart data={daily} maxBarSize={activePeriodMode === 'month' ? 14 : 28}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                                <XAxis dataKey="date" interval={activePeriodMode === 'month' ? 2 : 0} tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} />
                                <YAxis tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} allowDecimals={false} />
                                <Tooltip
                                    contentStyle={tooltipStyle}
                                    formatter={(value) => [value, t('dashboard.workers')]}
                                />
                                <defs>
                                    <linearGradient id="violetGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#8b5cf6" />
                                        <stop offset="100%" stopColor="#a78bfa" />
                                    </linearGradient>
                                </defs>
                                <Bar dataKey="workers" fill="url(#violetGrad)" radius={[6, 6, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>

            {/* Sesizări + Necesar */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                {/* Reclamații / Sesizări Reale */}
                <div className="ui-card overflow-hidden">
                    <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ui-separator)]">
                        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-red-500" aria-hidden="true" />
                            Sesizări Muncitori
                            {complaints.length > 0 && (
                                <span className="ml-1 bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse tabular-nums">
                                    {complaints.length}
                                </span>
                            )}
                        </h3>
                        <button type="button" onClick={() => navigate('/admin/complaints')} className="text-xs tenant-text hover:underline font-medium flex items-center gap-1">
                            <ChevronRight className="w-3 h-3" aria-hidden="true" /> Toate
                        </button>
                    </div>
                    {complaints.length === 0 ? (
                        <div className="px-5 py-8 text-center">
                            <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto mb-2" aria-hidden="true" />
                            <p className="text-sm text-slate-500 font-medium">Nicio sesizare deschisă</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-[var(--ui-separator)]">
                            {complaints.slice(0, 5).map(c => (
                                <div key={c.id} onClick={() => navigate('/admin/complaints')} className="px-5 py-3 hover:bg-red-50 dark:hover:bg-white/[0.04] cursor-pointer transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{c.user_name || 'Muncitor'}</p>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{c.title || c.content?.substring(0, 50)}</p>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <span className="text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-200 px-2 py-0.5 rounded-full">NOU</span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Cereri Magazie — cereri noi neaprobate */}
                <div className="ui-card overflow-hidden">
                    <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ui-separator)]">
                        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                            <Package className="w-4 h-4 text-amber-500" aria-hidden="true" />
                            Cereri Magazie (Noi)
                            {sesizari.length > 0 && (
                                <span className="ml-1 bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse tabular-nums">
                                    {sesizari.length}
                                </span>
                            )}
                        </h3>
                        <button type="button" onClick={() => navigate('/admin/material-requests')} className="text-xs tenant-text hover:underline font-medium flex items-center gap-1">
                            <ChevronRight className="w-3 h-3" aria-hidden="true" /> Toate
                        </button>
                    </div>
                    {sesizari.length === 0 ? (
                        <div className="px-5 py-8 text-center">
                            <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto mb-2" aria-hidden="true" />
                            <p className="text-sm text-slate-500 font-medium">Nicio sesizare nouă</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-[var(--ui-separator)]">
                            {sesizari.slice(0, 5).map(req => (
                                <div key={req.id} onClick={() => navigate('/admin/material-requests')} className="px-5 py-3 hover:bg-amber-50 dark:hover:bg-white/[0.04] cursor-pointer transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{req.user_name || 'Muncitor'}</p>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{req.items_text?.split('\n')[0]?.substring(0, 50)}</p>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <span className="text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-200 px-2 py-0.5 rounded-full">NOU</span>
                                            <p className="text-[10px] text-slate-400 mt-1">{req.site_name || '—'}</p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Necesar + Livrat */}
                <div className="ui-card overflow-hidden flex flex-col">
                    <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ui-separator)]">
                        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                            <Package className="w-4 h-4 tenant-text" aria-hidden="true" />
                            Necesar de Livrat
                            {necesar.length > 0 && (
                                <span className="ml-1 tenant-badge text-[10px] font-black px-2 py-0.5 rounded-full tabular-nums">
                                    {necesar.length}
                                </span>
                            )}
                        </h3>
                        <button type="button" onClick={() => navigate('/admin/material-requests')} className="text-xs tenant-text hover:underline font-medium flex items-center gap-1">
                            <ChevronRight className="w-3 h-3" aria-hidden="true" /> Toate
                        </button>
                    </div>
                    {necesar.length === 0 ? (
                        <div className="px-5 py-5 text-center">
                            <CheckCircle className="w-7 h-7 text-emerald-400 mx-auto mb-1" aria-hidden="true" />
                            <p className="text-sm text-slate-500 font-medium">Totul a fost livrat</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-[var(--ui-separator)]">
                            {necesar.slice(0, 4).map(req => (
                                <div key={req.id} onClick={() => navigate('/admin/material-requests')} className="px-5 py-3 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] cursor-pointer transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <AvatarImg path={req.avatar_path} name={req.user_name} size="w-7 h-7" textSize="text-[10px]" />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{req.user_name || 'Muncitor'}</p>
                                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{req.items_text?.split('\n')[0]?.substring(0, 50)}</p>
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <span className="text-[10px] font-bold tenant-badge px-2 py-0.5 rounded-full">APROBAT</span>
                                            <p className="text-[10px] text-slate-400 mt-1">{req.site_name || '—'}</p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Livrat Recent */}
                    <div className="border-t-2 border-[var(--ui-separator)] mt-auto">
                        <div className="px-5 py-2 bg-black/[0.025] dark:bg-white/[0.04] flex items-center justify-between">
                            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                <CheckCircle className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                                Livrat Recent
                                {livrat.length > 0 && (
                                    <span className="bg-emerald-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full tabular-nums">{livrat.length}</span>
                                )}
                            </p>
                        </div>
                        {livrat.length === 0 ? (
                            <div className="px-5 py-4 text-center">
                                <p className="text-xs text-slate-400">Nicio livrare înregistrată</p>
                            </div>
                        ) : (
                            <div className="divide-y divide-[var(--ui-separator)] max-h-52 overflow-y-auto">
                                {livrat.map(req => (
                                    <div key={req.id} onClick={() => navigate('/admin/material-requests')} className="px-5 py-3 hover:bg-emerald-50 dark:hover:bg-white/[0.04] cursor-pointer transition-colors">
                                        <div className="flex items-center justify-between mb-1 gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <AvatarImg path={req.avatar_path} name={req.user_name} size="w-6 h-6" textSize="text-[9px]" />
                                                <span className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">{req.user_name || 'Muncitor'}</span>
                                            </div>
                                            <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                                                {req.updated_at ? new Date(req.updated_at).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' }) : ''}
                                            </span>
                                        </div>
                                        {req.site_name && req.site_name !== 'N/A' && (
                                            <div className="flex items-center gap-1 mb-1 mt-1">
                                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                                                <span className="text-xs font-semibold tenant-text truncate">{req.site_name}</span>
                                            </div>
                                        )}
                                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{req.items_text?.split('\n')[0]?.substring(0, 60)}</p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Live Workers Table */}
            {(() => {
                const liveWorkers = activeWorkers.filter(w => w.status !== 'terminat')
                const doneWorkers = activeWorkers.filter(w => w.status === 'terminat')
                const columns = [
                    {
                        key: 'worker',
                        label: t('dashboard.worker'),
                        sortable: true,
                        sortFn: (a, b) => (a.worker_name || '').localeCompare(b.worker_name || ''),
                        render: (worker) => (
                            <div className="flex items-center gap-3">
                                <AvatarImg path={worker.avatar_path} name={worker.worker_name} size="w-10 h-10" />
                                <div>
                                    <button type="button" className="text-sm font-semibold tenant-text hover:underline cursor-pointer text-left" onClick={(e) => { e.stopPropagation(); openWorkerDetail(worker) }}>{worker.worker_name}</button>
                                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{worker.employee_code}</div>
                                </div>
                            </div>
                        )
                    },
                    {
                        key: 'site_name',
                        label: t('dashboard.site'),
                        sortable: true,
                        render: (worker) => (
                            <div className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-300">
                                <Building2 className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                                {worker.site_name || '—'}
                            </div>
                        )
                    },
                    {
                        key: 'check_in_time',
                        label: t('dashboard.check_in'),
                        sortable: true,
                        render: (worker) => <span className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">{worker.check_in_time ? new Date(worker.check_in_time).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }) : '—'}</span>
                    },
                    {
                        key: 'worked_hours',
                        label: t('dashboard.hours_worked'),
                        sortable: true,
                        sortFn: (a, b) => getLiveHours(a) - getLiveHours(b),
                        render: (worker) => (
                            <>
                                <span className={`text-sm font-bold tabular-nums ${worker.status === 'terminat' ? 'text-slate-600 dark:text-slate-300' : 'tenant-text'}`}>
                                    {formatTime(getLiveHours(worker))}
                                </span>
                                {worker.status !== 'terminat' && !wHasLoss(worker) && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />}
                                {worker.break_hours > 0 && <span className="text-xs text-orange-500 ml-2 tabular-nums">({t('dashboard.break')}: {formatTime(worker.break_hours)})</span>}
                            </>
                        )
                    },
                    {
                        key: 'status',
                        label: t('common.status'),
                        sortable: true,
                        render: (worker) => <StatusBadge status={worker.status} is_on_break={worker.is_on_break} is_outside_geofence={worker.is_outside_geofence} gps_lost={worker.gps_lost} />
                    },
                    {
                        key: 'activities',
                        label: t('dashboard.activities'),
                        sortable: false,
                        render: (worker) => (
                            worker.activities && worker.activities.length > 0 ? (
                                <div className="relative group inline-block">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            const rect = e.currentTarget.getBoundingClientRect()
                                            setActivityPopup(activityPopup?.worker_id === worker.worker_id ? null : { ...worker, anchorRect: rect })
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300 cursor-pointer hover:bg-violet-200 dark:hover:bg-violet-900/60 transition-colors"
                                    >
                                        <Activity className="w-3 h-3" aria-hidden="true" />
                                        {worker.activities.length} {worker.activities.length === 1 ? 'activitate' : 'activități'}
                                    </button>
                                </div>
                            ) : <span className="text-xs text-slate-400">—</span>
                        )
                    }
                ]

                function wHasLoss(w) {
                    return w.gps_lost || w.status === 'gps_pierdut'
                }

                return (
                    <>
                        {/* Active Workers */}
                        <div id="live-workers-table" className="ui-card overflow-visible mb-4 scroll-mt-24">
                            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ui-separator)]">
                                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                                    <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                                    {t('dashboard.live_workers_title')}
                                </h3>
                                <div className="flex items-center gap-3">
                                    <button type="button" onClick={() => navigate('/admin/timesheets')} className="text-xs tenant-text hover:underline font-medium flex items-center gap-1">
                                        <Eye className="w-3 h-3" aria-hidden="true" /> {t('nav.timesheets')}
                                    </button>
                                    <button type="button" aria-label="Reîmprospătează muncitorii activi" onClick={fetchActiveWorkers} disabled={workersLoading} className="p-1.5 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full transition-colors">
                                        <RefreshCw className={`w-3.5 h-3.5 text-slate-600 dark:text-slate-300 ${workersLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                            {liveWorkers.length === 0 ? (
                                <div className="px-5 py-8 text-center text-slate-400">
                                    <Users className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                                    <p className="font-medium text-slate-500 dark:text-slate-300">{t('dashboard.no_active_workers')}</p>
                                    <p className="text-xs mt-1">{t('dashboard.will_appear_on_checkin')}</p>
                                </div>
                            ) : (
                                <div className="p-4">
                                    <DataTable
                                        columns={columns}
                                        data={liveWorkers}
                                        searchable={true}
                                        searchPlaceholder="Caută muncitor..."
                                        pagination={true}
                                        itemsPerPage={10}
                                    />
                                </div>
                            )}
                        </div>

                        {/* Finished Workers */}
                        {doneWorkers.length > 0 && (
                            <div className="ui-card overflow-visible mb-6">
                                <div className="flex items-center justify-between px-5 py-3 border-b border-[var(--ui-separator)] bg-black/[0.025] dark:bg-white/[0.04]">
                                    <h3 className="text-sm font-bold text-slate-500 dark:text-slate-300 flex items-center gap-2">
                                        <CheckCircle className="w-4 h-4 text-slate-400" aria-hidden="true" /> {t('dashboard.finished_today')}
                                    </h3>
                                </div>
                                <div className="p-4">
                                    <DataTable
                                        columns={columns}
                                        data={doneWorkers}
                                        searchable={true}
                                        searchPlaceholder="Caută muncitor terminat..."
                                        pagination={true}
                                        itemsPerPage={5}
                                    />
                                </div>
                            </div>
                        )}
                    </>
                )
            })()}

            {/* Quick Actions */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <QuickAction icon={Clock} title={t('nav.timesheets')} desc={t('dashboard.view_timesheets')} color="bg-blue-500" onClick={() => navigate('/admin/timesheets')} />
                <QuickAction icon={BarChart3} title={t('nav.reports')} desc={t('dashboard.generate_report')} color="bg-indigo-500" onClick={() => navigate('/admin/reports')} />
                <QuickAction icon={Activity} title={t('nav.activities')} desc={t('dashboard.manage_catalog')} color="bg-violet-500" onClick={() => navigate('/admin/activities')} />
                <QuickAction icon={Users} title={t('nav.users')} desc={`${stats.total_users} ${t('users.total_label')}`} color="bg-slate-600" onClick={() => navigate('/admin/users')} />
            </div>

            {/* Worker Detail Inspector Sheet */}
            {selectedWorker && (
                <div className="fixed inset-0 z-[80] flex justify-end p-2 sm:p-4 overscroll-contain">
                    <div className="fixed inset-0 ui-sheet-backdrop" onClick={closeWorkerDetail} />
                    <div role="dialog" aria-modal="true" aria-label={workerDetail?.worker?.full_name || 'Detalii angajat'} className="w-full max-w-lg ui-sheet overflow-y-auto overscroll-contain relative z-10 max-h-full motion-safe:animate-slide-in-right">
                        <div className="sticky top-0 ui-sheet-header px-5 py-3.5 flex items-center justify-between z-20">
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
                                    <AvatarImg path={workerDetail.worker.avatar_path} name={workerDetail.worker.full_name} size="w-16 h-16" textSize="text-xl" />
                                    <div className="min-w-0">
                                        <h2
                                            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white hover:text-[var(--tenant-accent-text)] cursor-pointer transition-colors truncate"
                                            onClick={() => navigate(`/admin/employees/${workerDetail.worker.id}`)}
                                        >
                                            {workerDetail.worker.full_name}
                                        </h2>
                                        <p className="text-sm text-slate-500 dark:text-slate-400 tabular-nums mb-1">{workerDetail.worker.employee_code} • {workerDetail.worker.role_name}</p>
                                        <StatusBadge status={selectedWorker.status} is_on_break={selectedWorker.is_on_break} is_outside_geofence={selectedWorker.is_outside_geofence} gps_lost={selectedWorker.gps_lost} />
                                    </div>
                                </div>

                                {/* Contact */}
                                <div className="ui-inset-card p-4 space-y-2.5">
                                    {workerDetail.worker.phone && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <Phone className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <a href={`tel:${workerDetail.worker.phone}`} className="tenant-text font-medium hover:underline tabular-nums">{workerDetail.worker.phone}</a>
                                        </div>
                                    )}
                                    {workerDetail.worker.email && (
                                        <div className="flex items-center gap-3 text-sm">
                                            <Mail className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                                            <span className="text-slate-700 dark:text-slate-200 truncate">{workerDetail.worker.email}</span>
                                        </div>
                                    )}
                                </div>

                                {/* Today's Shift Summary */}
                                <div>
                                    <h3 className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.06em] mb-3">{t('dashboard.todays_shift')}</h3>
                                    <div className="grid grid-cols-3 gap-2.5">
                                        <div className="ui-inset-card p-3 text-center">
                                            <div className="text-lg font-bold tenant-text tabular-nums">{formatTime(getLiveHours(selectedWorker))}</div>
                                            <div className="text-[10px] font-medium text-slate-600 dark:text-slate-300 mt-0.5">{t('dashboard.hours_worked')}</div>
                                        </div>
                                        <div className="ui-inset-card p-3 text-center">
                                            <div className="text-lg font-bold text-orange-600 dark:text-orange-400 tabular-nums">{formatTime(selectedWorker.break_hours || 0)}</div>
                                            <div className="text-[10px] font-medium text-slate-600 dark:text-slate-300 mt-0.5">{t('dashboard.break')}</div>
                                        </div>
                                        <div className="ui-inset-card p-3 text-center">
                                            <div className="text-lg font-bold text-slate-800 dark:text-white tabular-nums">
                                                {selectedWorker.check_in_time ? new Date(selectedWorker.check_in_time).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }) : '—'}
                                            </div>
                                            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">Check-in</div>
                                        </div>
                                    </div>
                                </div>

                                {/* Today's Activities */}
                                {selectedWorker.activities && selectedWorker.activities.length > 0 && (
                                    <div>
                                        <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3">{t('dashboard.reported_activities_today')}</h3>
                                        <div className="space-y-2">
                                            {selectedWorker.activities.map((act, i) => (
                                                <div key={i} className="ui-inset-card flex items-center justify-between px-4 py-3">
                                                    <div>
                                                        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{act.name}</span>
                                                        {act.added_at && (
                                                            <span className="ml-2 text-[11px] text-slate-400 tabular-nums">
                                                                {new Date(act.added_at).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="text-sm font-bold tenant-text tabular-nums">{act.quantity} <span className="text-xs text-slate-400 font-normal">{act.unit_type}</span></span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* History Summary */}
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="ui-inset-card p-4 text-center">
                                        <div className="text-2xl font-bold tenant-text tabular-nums">{workerDetail.summary.total_days}</div>
                                        <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">{t('dashboard.total_days_worked')}</div>
                                    </div>
                                    <div className="ui-inset-card p-4 text-center">
                                        <div className="text-2xl font-bold text-[var(--status-ok)] tabular-nums">{formatTime(workerDetail.summary.total_hours)}</div>
                                        <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1">{t('reports.total_hours')}</div>
                                    </div>
                                </div>

                                {/* Recent History */}
                                <div>
                                    <h3 className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.06em] mb-3">{t('dashboard.recent_timesheets')}</h3>
                                    <div className="space-y-2.5">
                                        {workerDetail.history.slice(0, 7).map((entry, i) => (
                                            <div key={i} className="ui-card p-3.5">
                                                <div className="flex items-center justify-between mb-1">
                                                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                                        {new Date(entry.date).toLocaleDateString('ro-RO', { timeZone: 'Europe/Berlin', weekday: 'short', day: 'numeric', month: 'short' })}
                                                    </span>
                                                    <span className="text-sm font-bold tenant-text tabular-nums">{formatTime(entry.worked_hours)}</span>
                                                </div>
                                                <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                                    <span className="flex items-center gap-1"><Building2 className="w-3 h-3" aria-hidden="true" /> {entry.site_name}</span>
                                                    {entry.check_in && <span className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" /> {new Date(entry.check_in).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}</span>}
                                                </div>
                                                {entry.activities.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5 mt-2">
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
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center justify-center py-20 text-slate-400"><p>Eroare la încărcarea datelor</p></div>
                        )}
                    </div>
                </div>
            )}

            {/* Activity Popup (Portal) */}
            {activityPopup && (
                <>
                    <div className="fixed inset-0 z-[100]" onClick={() => setActivityPopup(null)} />
                    <div
                        className="fixed z-[110] ui-glass-popover text-[var(--ui-label)] rounded-2xl p-3.5 min-w-[240px] max-w-[320px] motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 duration-200"
                        style={{
                            top: Math.max(10, Math.min(activityPopup.anchorRect.top - 10, window.innerHeight - 200)),
                            left: Math.max(10, Math.min(activityPopup.anchorRect.left, window.innerWidth - 260)),
                        }}
                    >
                        <div className="flex items-center justify-between mb-3 border-b border-[var(--ui-separator)] pb-2">
                            <h4 className="font-bold text-[10px] text-[var(--ui-label-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                                <Activity className="w-3.5 h-3.5 tenant-text" aria-hidden="true" />
                                Activități Raportate
                            </h4>
                            <button type="button" aria-label="Închide" onClick={() => setActivityPopup(null)} className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/10 rounded-full text-[var(--ui-label-secondary)] hover:text-[var(--ui-label)] transition-colors">
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        </div>
                        <div className="space-y-2 max-h-[40vh] overflow-y-auto hide-scrollbar">
                            {activityPopup.activities.map((a, i) => (
                                <div key={i} className="ui-inset-card flex justify-between items-center gap-4 p-2.5">
                                    <span className="font-medium text-xs">{a.name}</span>
                                    <span className="font-bold tenant-text text-xs whitespace-nowrap tabular-nums">{a.quantity} <span className="text-[10px] text-[var(--ui-label-tertiary)] font-normal">{a.unit_type}</span></span>
                                </div>
                            ))}
                        </div>
                    </div>
                </>
            )}

            <style>{`
                @keyframes slideInRight { from { transform: translateX(100%); } to { transform: translateX(0); } }
            `}</style>
        </div>
    )
}

/* ─── Helper Components ─── */

function AvatarImg({ path, name, size = 'w-8 h-8', textSize = 'text-xs' }) {
    if (path) {
        return (
            <div className="shrink-0 group flex items-center justify-center">
                <img
                    src={path.startsWith('http') ? path : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${path}`}
                    alt=""
                    className={`${size} rounded-2xl object-cover object-[center_20%] ring-1 ring-slate-200 dark:ring-slate-700 shrink-0 relative z-0 hover:z-50 transition-transform duration-200 hover:scale-[2.5] hover:shadow-2xl`}
                    onError={(e) => { e.target.style.display = 'none'; e.target.nextElementSibling.style.display = 'flex' }}
                />
                <div className={`${size} rounded-2xl bg-slate-100 dark:bg-slate-800 items-center justify-center font-bold ${textSize} text-slate-500 shrink-0 hidden`}>
                    {name?.substring(0, 2).toUpperCase() || 'W'}
                </div>
            </div>
        )
    }
    return (
        <div className={`${size} rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold ${textSize} text-slate-500 shrink-0`}>
            {name?.substring(0, 2).toUpperCase() || 'W'}
        </div>
    )
}

function StatusBadge({ status, is_on_break, is_outside_geofence, gps_lost }) {
    const { t } = useTranslation()
    if (status === 'geofence' || is_outside_geofence) {
        return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"><ShieldAlert className="w-3 h-3" /> {t('dashboard.outside_zone')}</span>
    }
    if (status === 'gps_pierdut' || gps_lost) {
        return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"><WifiOff className="w-3 h-3" /> {t('dashboard.gps_lost')}</span>
    }
    if (status === 'pauză' || is_on_break) {
        return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300"><Coffee className="w-3 h-3" /> {t('dashboard.on_break_status')}</span>
    }
    if (status === 'terminat') {
        return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-black/[0.06] text-slate-600 dark:bg-white/[0.1] dark:text-slate-300"><CheckCircle className="w-3 h-3" /> {t('dashboard.done')}</span>
    }
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700 dark:bg-emerald-950/60 dark:text-emerald-300"><span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> {t('dashboard.working')}</span>
}

function KPICard({ label, value, icon: Icon, tone = 'blue', onClick, pulse, isText }) {
    const toneStyles = {
        blue: 'tenant-soft tenant-text',
        indigo: 'bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/18 dark:text-indigo-400',
        emerald: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-400/18 dark:text-emerald-400',
        orange: 'bg-orange-500/12 text-orange-600 dark:bg-orange-400/18 dark:text-orange-400',
        sky: 'bg-sky-500/12 text-sky-600 dark:bg-sky-400/18 dark:text-sky-400',
        violet: 'bg-violet-500/12 text-violet-600 dark:bg-violet-400/18 dark:text-violet-400',
    }
    return (
        <div
            onClick={onClick}
            className={`ui-card p-4 transition-all duration-200 min-w-0 ${onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md' : ''}`}
        >
            <div className="flex items-center justify-between mb-2.5">
                <div className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${toneStyles[tone] || toneStyles.blue}`}>
                    <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                </div>
                {pulse && <span className="w-2 h-2 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20 animate-pulse" />}
            </div>
            <div className={`${isText ? 'text-xl sm:text-[22px]' : 'text-2xl sm:text-[26px]'} font-bold tracking-tight text-slate-900 dark:text-white tabular-nums truncate`}>
                {value}
            </div>
            <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400 mt-0.5 truncate">{label}</div>
        </div>
    )
}

function QuickAction({ icon: Icon, title, desc, color, onClick }) {
    return (
        <div onClick={onClick} className="ui-card p-4 cursor-pointer hover:-translate-y-0.5 hover:shadow-md transition-all">
            <div className="flex items-start gap-3">
                <div className={`p-2 ${color} rounded-full`}>
                    <Icon className="w-4 h-4 text-white" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{desc}</p>
                </div>
            </div>
        </div>
    )
}
