import { useState, useEffect, useRef } from 'react'
import { useNavigate, Outlet, NavLink, useLocation } from 'react-router-dom'
import { useAdminStore } from '../../store/adminStore'
import api from '../../lib/api'
import { useTranslation } from 'react-i18next'
import LanguageSelector from '../../components/LanguageSelector'
import { getTodayBerlin } from '../../lib/date'
import {
    LayoutDashboard, Users, Building2, FileText, Settings, LogOut,
    ChevronLeft, Clock, Activity, Bell, ChevronRight, Camera, Sun, Moon, Truck, Package, Briefcase, Shield, HardHat, MessageSquareWarning, BedDouble, Wallet, PackageSearch, AlertTriangle, Megaphone, Calendar, ClipboardList, Sparkles,
    ShoppingCart,
    Coins,
    Gauge
} from 'lucide-react'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/api', '') || ''

export default function AdminDashboard() {
    const { admin, logout, updateAdmin } = useAdminStore()
    const navigate = useNavigate()
    const location = useLocation()
    const { t } = useTranslation()
    const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true))
    const [showNotifications, setShowNotifications] = useState(false)
    const [notifications, setNotifications] = useState([])
    const [notifCount, setNotifCount] = useState(0)
    const [lastSeenCount, setLastSeenCount] = useState(0)
    const notifRef = useRef(null)

    // Birthdays
    const [birthdayUsers, setBirthdayUsers] = useState([])
    const [showBirthdayPopup, setShowBirthdayPopup] = useState(false)

    const handleLogout = () => {
        logout()
        navigate('/admin/login')
    }

    // Auto-refresh admin profile (name, avatar) without re-login
    useEffect(() => {
        const refreshProfile = async () => {
            try {
                const res = await api.get('/admin/me')
                if (res.data) updateAdmin(res.data)
            } catch { /* silently fail */ }
        }
        refreshProfile()
    }, [])

    // Fetch notifications
    const fetchNotifications = async () => {
        try {
            const res = await api.get('/admin/notifications/feed')
            const events = res.data?.events || []
            setNotifications(events)
            setNotifCount(events.length)
        } catch (e) { /* silently fail */ }
    }

    useEffect(() => {
        fetchNotifications()
        const t = setInterval(fetchNotifications, 30000)
        return () => clearInterval(t)
    }, [])

    // Fetch Birthdays
    useEffect(() => {
        const checkBirthdays = async () => {
            const todayStr = getTodayBerlin()
            const lastShown = localStorage.getItem('pontaj_birthday_shown_date')
            if (lastShown === todayStr) return

            try {
                const res = await api.get('/admin/users/', { params: { page_size: 1000, is_active: true } })
                const users = Array.isArray(res.data?.users) ? res.data.users : (Array.isArray(res.data) ? res.data : [])
                const today = new Date()
                const todayMonth = today.getMonth() + 1
                const todayDay = today.getDate()

                const bdays = users.filter(u => {
                    if (!u.birth_date || u.birth_date === 'None') return false
                    const b = new Date(u.birth_date)
                    return b.getMonth() + 1 === todayMonth && b.getDate() === todayDay
                })

                if (bdays.length > 0) {
                    setBirthdayUsers(bdays)
                    setShowBirthdayPopup(true)
                    localStorage.setItem('pontaj_birthday_shown_date', todayStr)
                }
            } catch (e) { }
        }
        checkBirthdays()
    }, [])

    // Fetch open complaints count for badge
    const [openComplaintsCount, setOpenComplaintsCount] = useState(0)
    const fetchComplaintsCount = async () => {
        try {
            const res = await api.get('/admin/complaints/unread-count')
            setOpenComplaintsCount(res.data?.count || 0)
        } catch { /* silently */ }
    }
    useEffect(() => {
        fetchComplaintsCount()
        const t = setInterval(fetchComplaintsCount, 60000)
        return () => clearInterval(t)
    }, [])

    // Close panel on outside click
    useEffect(() => {
        const handler = (e) => {
            if (notifRef.current && !notifRef.current.contains(e.target)) {
                setShowNotifications(false)
            }
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
    }, [])

    const unreadCount = Math.max(0, notifCount - lastSeenCount)

    // Sidebar Categories
    const categories = [
        {
            id: 'general',
            label: 'General',
            items: [
                { path: '/admin/dashboard', icon: LayoutDashboard, label: t('nav.dashboard') },
                { path: '/admin/timesheets', icon: Clock, label: t('nav.timesheets') },
                { path: '/admin/payroll', icon: Coins, label: 'Salarizare & Pontaj' },
                ...(admin?.is_super_admin ? [{ path: '/admin/site-progress', icon: Gauge, label: 'Rapoarte Șantier' }] : []),
                { path: '/admin/reports', icon: FileText, label: t('nav.reports') },
            ]
        },
        {
            id: 'hr',
            label: 'Resurse Umane',
            items: [
                { path: '/admin/employees', icon: HardHat, label: 'Angajați' },
                { path: '/admin/teams', icon: Users, label: t('nav.teams') },
                { path: '/admin/leaves', icon: Calendar, label: 'Concedii' },
                { path: '/admin/accommodations', icon: BedDouble, label: 'Cazări' },
            ]
        },
        {
            id: 'operations',
            label: 'Operațiuni',
            items: [
                { path: '/admin/tasks', icon: ClipboardList, label: 'Sarcini' },
                { path: '/admin/sites', icon: Building2, label: t('nav.sites') },
                { path: '/admin/clients', icon: Briefcase, label: t('nav.clients', 'Clienți') },
                { path: '/admin/activities', icon: Activity, label: t('nav.activities') },
                { path: '/admin/site-photos', icon: Camera, label: t('nav.site_photos') },
            ]
        },
        {
            id: 'logistics',
            label: 'Logistică & Financiar',
            items: [
                { path: '/admin/warehouse', icon: Package, label: t('nav.warehouse', 'Magazie') },
                { path: '/admin/fleet', icon: Truck, label: t('nav.fleet') },
                { path: '/admin/fleet-cleaning', icon: Sparkles, label: 'Curățenie Auto' },
                { path: '/admin/material-requests', icon: PackageSearch, label: 'Necesar Materiale' },
                { path: '/admin/expenses', icon: Wallet, label: 'Deconturi / Cheltuieli' },
                { path: '/admin/logistics/deliveries', icon: ShoppingCart, label: 'Livrări' },
            ]
        },
        {
            id: 'support',
            label: 'Suport & Alerte',
            items: [
                { path: '/admin/alerts', icon: Megaphone, label: 'Avizier (Alerte)' },
                { path: '/admin/emergencies', icon: AlertTriangle, label: 'Urgențe' },
                { path: '/admin/complaints', icon: MessageSquareWarning, label: 'Sesizări', badge: openComplaintsCount },
            ]
        },
        {
            id: 'system',
            label: 'Sistem',
            items: [
                { path: '/admin/users', icon: Shield, label: 'Utilizatori' },
                { path: '/admin/settings', icon: Settings, label: t('nav.settings') },
                { path: '/admin/notifications', icon: Bell, label: t('nav.notifications') },
            ]
        }
    ]

    const filteredCategories = categories.map(cat => ({
        ...cat,
        items: admin?.role === 'LOGISTICS'
            ? cat.items.filter(item => [
                '/admin/warehouse',
                '/admin/fleet',
                '/admin/fleet-cleaning',
                '/admin/material-requests',
                '/admin/expenses',
                '/admin/alerts',
                '/admin/emergencies',
                '/admin/complaints'
            ].includes(item.path))
            : cat.items
    })).filter(cat => cat.items.length > 0)

    const [expandedCategories, setExpandedCategories] = useState({ general: true })

    // Auto-expand category based on current route
    useEffect(() => {
        setExpandedCategories(prev => {
            const next = { ...prev }
            let found = false
            filteredCategories.forEach(cat => {
                if (cat.items.some(item => location.pathname.startsWith(item.path))) {
                    next[cat.id] = true
                    found = true
                }
            })
            return found ? next : prev
        })
    }, [location.pathname])

    const toggleCategory = (id) => {
        setExpandedCategories(prev => ({
            ...prev,
            [id]: !prev[id]
        }))
    }

    const [darkMode, setDarkMode] = useState(() => {
        if (typeof window !== 'undefined') {
            return localStorage.getItem('theme') === 'dark'
        }
        return false
    })

    useEffect(() => {
        if (darkMode) {
            document.documentElement.classList.add('dark')
            localStorage.setItem('theme', 'dark')
        } else {
            document.documentElement.classList.remove('dark')
            localStorage.setItem('theme', 'light')
        }
    }, [darkMode])

    return (
        <div className="h-screen w-full apple-canvas-ambient flex font-sans text-slate-900 dark:text-slate-100 transition-colors duration-300 overflow-hidden md:p-3 md:gap-3">
            {/* Sidebar (macOS Tahoe Floating Liquid Glass Chrome) */}
            <aside className={`${sidebarOpen ? 'w-64' : 'w-[72px]'} ui-glass-sidebar md:rounded-[22px] text-slate-800 dark:text-slate-100 transition-all duration-300 flex flex-col z-50 relative shrink-0 border-r md:border border-black/[0.07] dark:border-white/15`}>

                {/* Floating Toggle Button */}
                <button
                    type="button"
                    onClick={() => setSidebarOpen(!sidebarOpen)}
                    className="absolute -right-3.5 top-5 md:top-[26px] w-7 h-7 bg-white dark:bg-[#2c2c2e] border border-black/10 dark:border-white/15 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-[var(--tenant-accent-text)] shadow-md z-[60] motion-safe:transition-transform duration-200 hover:scale-105"
                    aria-label={sidebarOpen ? t('admin.collapse_menu') : t('admin.expand_menu')}
                    aria-expanded={sidebarOpen}
                    title={sidebarOpen ? t('admin.collapse_menu') : t('admin.expand_menu')}
                >
                    {sidebarOpen ? <ChevronLeft className="w-4 h-4 ml-[-1px]" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 mr-[-1px]" aria-hidden="true" />}
                </button>
                {/* Logo Area */}
                <div className={`h-16 md:h-20 flex items-center border-b border-black/[0.06] dark:border-white/[0.1] shrink-0 transition-colors ${sidebarOpen ? 'px-3' : 'px-0 justify-center'}`}>
                    <div className={`flex items-center ${sidebarOpen ? 'gap-2 w-full' : 'justify-center'}`}>
                        <div className={`flex items-center justify-center shrink-0 ${sidebarOpen ? 'w-16 h-16 ml-1' : 'w-12 h-12'}`}>
                            <img src="/log_elef.png" alt="Elefant Logo" className={`w-full h-full object-contain origin-center transition-transform pointer-events-none select-none ${sidebarOpen ? 'scale-[1.7] translate-y-0.5' : 'scale-[1.2]'}`} />
                        </div>
                        {sidebarOpen && (
                            <div className="flex-1 min-w-0 pl-3 pr-2">
                                <h2 className="font-bold text-[13.5px] leading-tight tracking-tight text-slate-900 dark:text-white/95">Smart Timesheet</h2>
                                <p className="text-[10px] tenant-text uppercase tracking-wider font-bold mt-0.5">Pontaj Digital</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Navigation */}
                <nav aria-label="Meniu administrator" className="flex-1 px-2.5 py-4 space-y-4 overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                    {filteredCategories.map((cat, index) => (
                        <div key={cat.id} className="space-y-1">
                            {/* Category Header (Only visible if sidebar open) */}
                            {sidebarOpen && (
                                <button
                                    type="button"
                                    onClick={() => toggleCategory(cat.id)}
                                    aria-expanded={expandedCategories[cat.id]}
                                    className="w-full flex items-center justify-between px-2.5 py-1.5 mb-0.5 cursor-pointer group select-none text-left rounded-lg hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                                >
                                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.06em] group-hover:text-slate-800 dark:group-hover:text-slate-200 transition-colors">
                                        {cat.label}
                                    </span>
                                    <ChevronRight aria-hidden="true" className={`w-3.5 h-3.5 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-transform duration-200 ${expandedCategories[cat.id] ? 'rotate-90' : ''}`} />
                                </button>
                            )}

                            {/* Items Container */}
                            <div className={`space-y-0.5 overflow-hidden transition-all duration-300 ${sidebarOpen ? (expandedCategories[cat.id] ? 'max-h-[600px] opacity-100' : 'max-h-0 opacity-0') : 'max-h-none opacity-100'}`}>
                                {cat.items.map((item) => (
                                    <NavLink
                                        key={item.path}
                                        to={item.path}
                                        style={({ isActive }) =>
                                            isActive
                                                ? {
                                                    background: 'var(--tenant-accent-gradient)',
                                                    color: 'var(--tenant-accent-fg)',
                                                    boxShadow: '0 4px 14px var(--tenant-accent-shadow)',
                                                }
                                                : undefined
                                        }
                                        className={({ isActive }) =>
                                            `relative flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 ${isActive
                                                ? 'font-semibold'
                                                : 'text-slate-700 dark:text-slate-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-white'
                                            }`
                                        }
                                        aria-label={!sidebarOpen ? item.label : undefined}
                                        title={!sidebarOpen ? item.label : undefined}
                                    >
                                        <item.icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                                        {sidebarOpen && <span className="text-[13.5px] truncate flex-1">{item.label}</span>}

                                        {/* Badge Support */}
                                        {sidebarOpen && item.badge > 0 && (
                                            <span className="ml-auto min-w-[20px] h-5 px-1.5 bg-orange-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                                                {item.badge > 99 ? '99+' : item.badge}
                                            </span>
                                        )}
                                        {!sidebarOpen && item.badge > 0 && (
                                            <span className="absolute left-7 top-1.5 w-2 h-2 bg-orange-500 rounded-full" aria-hidden="true" />
                                        )}
                                    </NavLink>
                                ))}
                            </div>

                            {/* Separator when collapsed */}
                            {!sidebarOpen && index < filteredCategories.length - 1 && (
                                <div className="h-px bg-black/[0.08] dark:bg-white/[0.08] my-3 mx-2" />
                            )}
                        </div>
                    ))}
                </nav>

                {/* Footer Brand */}
                <div className="py-3 px-3 border-t border-black/[0.06] dark:border-white/[0.1] shrink-0 flex flex-col items-center justify-center gap-1.5 w-full overflow-hidden">
                    <a
                        href="https://www.getapp.ro"
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-center bg-slate-900/90 dark:bg-white/[0.07] rounded-xl px-3 py-2 shadow-sm hover:opacity-95 transition-opacity"
                        title="Smart Timesheet by GetApp.ro"
                    >
                        {sidebarOpen ? (
                            <img src="/getapp_smart_timesheet_white.png" alt="GetApp" className="w-[156px] h-auto object-contain" />
                        ) : (
                            <img src="/getapp_smart_timesheet_icon.png" alt="GetApp Icon" className="w-8 h-8 object-contain" />
                        )}
                    </a>
                    {sidebarOpen ? (
                        <>
                            <a
                                href="https://www.getapp.ro"
                                target="_blank"
                                rel="noreferrer"
                                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-[var(--tenant-accent-text)] transition-colors mt-0.5"
                            >
                                www.getapp.ro
                            </a>
                            <div className="mt-1 pt-1.5 border-t border-[var(--ui-separator)] w-full text-center">
                                <p className="text-[10px] font-medium text-[var(--ui-label-tertiary)] tabular-nums leading-tight">
                                    Build {__APP_VERSION__}
                                </p>
                                <p className="text-[10px] text-[var(--ui-label-tertiary)] opacity-85 tabular-nums mt-0.5">
                                    {__BUILD_DATE__}
                                </p>
                            </div>
                        </>
                    ) : (
                        <span
                            title={`Build ${__APP_VERSION__} · ${__BUILD_DATE__}`}
                            className="text-[9.5px] font-semibold text-[var(--ui-label-tertiary)] tabular-nums mt-0.5"
                        >
                            {__APP_SHORT_VERSION__}
                        </span>
                    )}
                </div>
            </aside>

            {/* Right Stage: Single Full-Width Liquid Glass Header Aligned 1:1 with Sidebar Header (no title in header) */}
            <div className="flex-1 flex flex-col min-w-0 relative overflow-hidden md:gap-3">
                <header className="ui-glass-toolbar shrink-0 z-40 h-16 md:h-20 md:rounded-[22px] border-b md:border border-black/[0.07] dark:border-white/15 pl-6 pr-3 sm:px-5 flex items-center justify-end text-slate-900 dark:text-slate-100">
                    <div className="flex items-center gap-2 sm:gap-3 w-fit max-w-full ml-auto">
                        {/* Language Selector */}
                        <LanguageSelector variant={darkMode ? 'dark' : 'light'} />

                        <div className="hidden min-[380px]:block w-[1px] h-5 bg-black/10 dark:bg-white/15" aria-hidden="true"></div>

                        {/* Theme Toggle Button & Notifications */}
                        <div className="flex items-center gap-1 sm:gap-1.5">
                            <button
                                type="button"
                                onClick={() => setDarkMode(!darkMode)}
                                aria-label={darkMode ? t('admin.light_mode') : t('admin.dark_mode')}
                                aria-pressed={darkMode}
                                title={darkMode ? t('admin.light_mode') : t('admin.dark_mode')}
                                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors"
                            >
                                {darkMode
                                    ? <Moon className="w-[18px] h-[18px] tenant-text" aria-hidden="true" />
                                    : <Sun className="w-[18px] h-[18px] text-amber-500" aria-hidden="true" />
                                }
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate('/admin/complaints')}
                                aria-label={openComplaintsCount > 0 ? `Sesizări noi (${openComplaintsCount})` : 'Sesizări noi'}
                                className="w-9 h-9 rounded-full flex items-center justify-center transition-colors relative text-slate-700 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                                title="Sesizări Noi"
                            >
                                <MessageSquareWarning className="w-[18px] h-[18px]" aria-hidden="true" />
                                {openComplaintsCount > 0 && (
                                    <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 flex items-center justify-center bg-orange-500 text-white text-[9px] font-bold rounded-full ring-2 ring-white dark:ring-[#1c1c1e] tabular-nums">
                                        {openComplaintsCount > 99 ? '99+' : openComplaintsCount}
                                    </span>
                                )}
                            </button>
                            <button
                                type="button"
                                aria-label={unreadCount > 0 ? `Notificări necitite (${unreadCount})` : 'Notificări'}
                                className="w-9 h-9 rounded-full flex items-center justify-center transition-colors relative text-slate-700 dark:text-slate-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                                onClick={() => navigate('/admin/notifications')}
                            >
                                <Bell className="w-[18px] h-[18px]" aria-hidden="true" />
                                {unreadCount > 0 && (
                                    <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white dark:ring-[#1c1c1e]" aria-hidden="true"></span>
                                )}
                            </button>
                        </div>

                        <div className="hidden min-[380px]:block w-[1px] h-6 bg-black/10 dark:bg-white/15" aria-hidden="true"></div>

                        {/* User Profile */}
                        <div className="flex items-center gap-2.5 pl-0.5">
                            <div className="text-right hidden sm:block">
                                <p className="text-[13px] font-semibold leading-none text-slate-900 dark:text-white">{admin?.full_name}</p>
                                <button type="button" onClick={handleLogout} className="text-[11px] text-red-600 dark:text-red-400 hover:text-red-700 font-medium flex items-center justify-end w-full gap-1 mt-1 cursor-pointer hover:underline group">
                                    <LogOut className="w-3 h-3 group-hover:-translate-x-0.5 transition-transform" aria-hidden="true" /> {t('admin.logout')}
                                </button>
                            </div>
                            {admin?.avatar_path ? (
                                <img
                                    src={admin.avatar_path.startsWith('http') ? admin.avatar_path : `${API_BASE}${admin.avatar_path}`}
                                    alt={admin.full_name}
                                    className="w-9 h-9 rounded-full object-cover object-[center_20%] ring-2 ring-black/10 dark:ring-white/20 shadow-sm cursor-pointer hover:scale-105 transition-transform"
                                    onError={(e) => { e.target.style.display = 'none'; e.target.nextElementSibling.style.display = 'flex' }}
                                />
                            ) : null}
                            <div
                                style={{ background: 'var(--tenant-accent-gradient)', color: 'var(--tenant-accent-fg)' }}
                                className={`w-9 h-9 rounded-full items-center justify-center font-bold text-sm shadow-sm cursor-pointer border border-white/40 ${admin?.avatar_path ? 'hidden' : 'flex'}`}
                            >
                                {admin?.full_name?.charAt(0)}
                            </div>
                        </div>
                    </div>
                </header>

                <main className="flex-1 overflow-y-auto overflow-x-hidden relative custom-scrollbar">
                    <div className="relative w-full min-h-full pl-5 pr-4 py-4 sm:p-6">
                        <Outlet />
                    </div>
                </main>
            </div>

            {/* Birthday Popup */}
            {showBirthdayPopup && birthdayUsers.length > 0 && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain">
                    <div className="absolute inset-0 bg-slate-950/35 backdrop-blur-md" onClick={() => setShowBirthdayPopup(false)}></div>
                    <div role="dialog" aria-modal="true" className="apple-sheet w-full max-w-md relative z-10 overflow-hidden motion-safe:animate-in motion-safe:zoom-in-95 duration-300">
                        <div className="bg-gradient-to-r from-pink-500 to-rose-500 p-6 text-center">
                            <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-3 backdrop-blur-md">
                                <span className="text-3xl"></span>
                            </div>
                            <h3 className="text-2xl font-bold text-white mb-1">La mulți ani!</h3>
                            <p className="text-pink-100 text-sm">Astăzi își serbează ziua de naștere:</p>
                        </div>
                        <div className="p-6 space-y-4">
                            {birthdayUsers.map(u => (
                                <div key={u.id} className="flex items-center gap-4 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700">
                                    <div className="w-12 h-12 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600 dark:text-pink-400 font-bold text-lg overflow-hidden border-2 border-white dark:border-slate-800 shadow-sm shrink-0">
                                        {u.avatar_path ? <img src={u.avatar_path.startsWith('http') ? u.avatar_path : `${API_BASE}${u.avatar_path}`} className="w-full h-full object-cover" alt="" /> : u.full_name?.charAt(0)}
                                    </div>
                                    <div>
                                        <p className="font-bold text-slate-900 dark:text-white">{u.full_name}</p>
                                        <p className="text-xs text-slate-500">{u.employee_code} • {Math.floor((new Date() - new Date(u.birth_date)) / 31557600000)} ani</p>
                                    </div>
                                </div>
                            ))}
                            <button
                                onClick={() => setShowBirthdayPopup(false)}
                                className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl transition-colors mt-2"
                            >
                                Închide
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
