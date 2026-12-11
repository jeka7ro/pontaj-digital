import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import { useTranslation } from 'react-i18next'
import {
    Bell, Loader2, RefreshCw, Filter, Calendar, Clock, User,
    LogIn, LogOut, Coffee, RotateCcw, ChevronLeft, ChevronRight,
    Building2, Search
} from 'lucide-react'
import SearchableSelect from '../../components/SearchableSelect'

const API_BASE = import.meta.env.VITE_API_URL || ''

const EVENT_STYLES = {
    check_in: { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', label: 'Intrare', Icon: LogIn },
    check_out: { bg: 'bg-red-50', border: 'border-red-200', text: 'text-red-700', label: 'Ieșire', Icon: LogOut },
    break_start: { bg: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-700', label: 'Pauză', Icon: Coffee },
    break_end: { bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-700', label: 'Revenire', Icon: RotateCcw },
}

function AvatarImg({ path, name, size = 'w-8 h-8', textSize = 'text-xs' }) {
    if (path) {
        return (
            <div className={`shrink-0 group flex items-center justify-center`}>
                <img 
                    src={path.startsWith('http') ? path : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${path}`} 
                    alt="" 
                    className={`${size} rounded-2xl object-cover object-[center_20%] ring-1 ring-slate-200 shrink-0`} 
                    onError={(e) => { e.target.style.display = 'none'; e.target.nextElementSibling.style.display = 'flex' }} 
                />
                <div className={`${size} rounded-2xl bg-slate-100 flex items-center justify-center font-bold ${textSize} text-slate-500 shrink-0 hidden`}>
                    {name?.substring(0, 2).toUpperCase() || 'W'}
                </div>
            </div>
        )
    }
    return (
        <div className={`${size} rounded-2xl bg-slate-100 flex items-center justify-center font-bold ${textSize} text-slate-500 shrink-0`}>
            {name?.substring(0, 2).toUpperCase() || 'W'}
        </div>
    )
}

export default function NotificationsPage() {
    const { t } = useTranslation()
    const [events, setEvents] = useState([])
    const [loading, setLoading] = useState(true)
    const [total, setTotal] = useState(0)
    const [typeFilter, setTypeFilter] = useState('')
    const [searchQuery, setSearchQuery] = useState('')

    const fetchEvents = useCallback(async () => {
        try {
            setLoading(true)
            const res = await api.get('/admin/notifications/feed')
            setEvents(res.data.events || [])
            setTotal(res.data.total || 0)
        } catch (e) { console.error(e) }
        finally { setLoading(false) }
    }, [])

    useEffect(() => { fetchEvents() }, [fetchEvents])

    // Auto-refresh every 30 seconds
    useEffect(() => {
        const t = setInterval(fetchEvents, 30000)
        return () => clearInterval(t)
    }, [fetchEvents])

    const formatTime = (t) => {
        try {
            return new Date(t).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Berlin',  hour: '2-digit', minute: '2-digit', second: '2-digit' })
        } catch { return '' }
    }

    const formatDate = (t) => {
        try {
            return new Date(t).toLocaleDateString('ro-RO', { timeZone: 'Europe/Berlin',  day: 'numeric', month: 'long', year: 'numeric' })
        } catch { return '' }
    }

    // Filter events
    const filtered = events.filter(evt => {
        if (typeFilter && evt.type !== typeFilter) return false
        if (searchQuery) {
            const q = searchQuery.toLowerCase()
            if (!evt.message.toLowerCase().includes(q) && !evt.detail.toLowerCase().includes(q) && !(evt.worker_name || '').toLowerCase().includes(q)) return false
        }
        return true
    })

    // Group events by date
    const today = new Date().toLocaleDateString('ro-RO', { timeZone: 'Europe/Berlin',  day: 'numeric', month: 'long', year: 'numeric' })

    return (
        <div className="p-4 md:p-8">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Notificări</h1>
                        <span className="text-sm font-medium text-slate-500 dark:text-slate-400">{total} evenimente</span>
                    </div>
                    <button
                        type="button"
                        onClick={fetchEvents}
                        disabled={loading}
                        className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
                    >
                        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        Actualizează
                    </button>
                </div>

                {/* Filters */}
                <div className="ui-card rounded-2xl p-4 mb-6">
                    <div className="flex items-center gap-4 flex-wrap">
                        {/* Search */}
                        <div className="relative flex-1 min-w-[200px]">
                            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                placeholder="Caută după nume, șantier..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-9 pr-12 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full text-sm outline-none focus:border-[var(--tenant-accent)] focus:ring-2 focus:ring-[var(--tenant-accent-soft)] transition-all"
                            />
                            {searchQuery && (
                                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center bg-blue-500 text-white text-[10px] font-bold rounded-full min-w-[20px] px-1 h-5 shadow-sm">
                                    {filtered.length}
                                </div>
                            )}
                        </div>
                        {/* Type filter */}
                        <div className="flex items-center gap-2">
                            <Filter className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                            <SearchableSelect
                                autoWidth
                                showEmptyOption={false}
                                allowClear={false}
                                value={typeFilter}
                                onChange={setTypeFilter}
                                placeholder="Toate evenimentele"
                                searchPlaceholder="Caută eveniment..."
                                triggerClassName="!min-h-[40px] !py-1.5 !rounded-full"
                                options={[
                                    { value: '', label: 'Toate evenimentele' },
                                    { value: 'check_in', label: 'Intrări' },
                                    { value: 'check_out', label: 'Ieșiri' },
                                    { value: 'break_start', label: 'Pauze' },
                                    { value: 'break_end', label: 'Reveniri' },
                                ]}
                            />
                        </div>
                        {/* Today date badge */}
                        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-3.5 py-2 rounded-xl">
                            <Calendar className="w-4 h-4" />
                            <span className="font-medium">{today}</span>
                        </div>
                    </div>
                </div>

                {/* Events */}
                {loading ? (
                    <div className="flex items-center justify-center py-20">
                        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="ui-card rounded-2xl p-16 text-center">
                        <div className="w-16 h-16 bg-black/[0.05] dark:bg-white/[0.06] rounded-full flex items-center justify-center mx-auto mb-4">
                            <Bell className="w-8 h-8 text-slate-400" />
                        </div>
                        <p className="text-lg font-semibold text-slate-600 dark:text-slate-300">Niciun eveniment</p>
                        <p className="text-sm text-slate-400 mt-1">{searchQuery || typeFilter ? 'Încearcă alte filtre' : 'Evenimentele de azi vor apărea aici'}</p>
                    </div>
                ) : (
                    <div className="ui-card rounded-2xl overflow-hidden">
                        <table className="apple-table w-full">
                            <thead>
                                <tr className="border-b border-[var(--ui-separator)]">
                                    <th className="text-left px-5 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Tip</th>
                                    <th className="text-left px-5 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Muncitor</th>
                                    <th className="text-left px-5 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Eveniment</th>
                                    <th className="text-left px-5 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Șantier / Detalii</th>
                                    <th className="text-left px-5 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Data</th>
                                    <th className="text-left px-5 py-3.5 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide">Ora</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.map((evt, i) => {
                                    const style = EVENT_STYLES[evt.type] || { bg: 'bg-slate-50', border: 'border-slate-200', text: 'text-slate-600', label: evt.type, Icon: Bell }
                                    const { Icon } = style
                                    return (
                                        <tr key={i} className="border-b border-[var(--ui-separator)] transition-colors">
                                            {/* Type badge */}
                                            <td className="px-5 py-3.5">
                                                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${style.bg} ${style.text} ${style.border} border`}>
                                                    <Icon className="w-3.5 h-3.5" />
                                                    {style.label}
                                                </span>
                                            </td>
                                            {/* Worker */}
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-2.5">
                                                    <AvatarImg path={evt.avatar_path} name={evt.worker_name} size="w-8 h-8" />
                                                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">{evt.worker_name}</span>
                                                </div>
                                            </td>
                                            {/* Message */}
                                            <td className="px-5 py-3.5">
                                                <p className="text-sm text-slate-700 dark:text-slate-200">{evt.message}</p>
                                            </td>
                                            {/* Site / detail */}
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                                                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                    <span>{evt.detail}</span>
                                                </div>
                                            </td>
                                            {/* Date */}
                                            <td className="px-5 py-3.5">
                                                <span className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">{formatDate(evt.time)}</span>
                                            </td>
                                            {/* Time */}
                                            <td className="px-5 py-3.5">
                                                <span className="text-sm tabular-nums font-semibold text-slate-700 dark:text-slate-200 bg-black/[0.05] dark:bg-white/[0.08] px-2 py-0.5 rounded-md">
                                                    {formatTime(evt.time)}
                                                </span>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                        {/* Footer */}
                        <div className="px-5 py-3 bg-[var(--ui-surface-subtle)] border-t border-[var(--ui-separator)] text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
                            <span>{filtered.length} din {total} evenimente afișate</span>
                            <span className="flex items-center gap-1.5">
                                <RefreshCw className="w-3 h-3" /> Se actualizează automat la 30 secunde
                            </span>
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}
