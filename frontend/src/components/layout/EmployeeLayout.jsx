import React from 'react'
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Home, PackageOpen, Wrench, AlertTriangle, Car } from 'lucide-react'

export default function EmployeeLayout() {
    const location = useLocation()
    const navigate = useNavigate()
    const isHome = location.pathname === '/'

    const handleHomePress = async () => {
        if (isHome) {
            // Deja pe home — face refresh complet (curata cache GPS/locatie)
            try {
                if ('caches' in window) {
                    const keys = await caches.keys()
                    await Promise.all(keys.map(k => caches.delete(k)))
                }
                if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations()
                    await Promise.all(regs.map(r => r.unregister()))
                }
            } catch (e) { /* ignore */ }
            window.location.reload(true)
        } else {
            navigate('/')
        }
    }

    return (
        <div className="flex flex-col min-h-[100dvh] apple-canvas-ambient">
            {/* Main Content Area */}
            <main className="flex-grow flex flex-col min-w-0 pb-[calc(6.75rem+env(safe-area-inset-bottom,0px))]">
                <Outlet />
            </main>

            {/* Bottom Navigation Bar (iOS 26 Floating Liquid Glass Capsule) */}
            <nav
                aria-label="Navigare angajat"
                className="ui-glass-toolbar fixed bottom-[max(0.65rem,env(safe-area-inset-bottom,0px))] inset-x-3 max-w-md mx-auto px-2 py-1.5 flex justify-between items-center z-50 rounded-[28px]"
            >
                {/* 2. Materiale */}
                <NavLink
                    to="/material-requests"
                    className={({ isActive }) =>
                        `flex flex-col items-center justify-center flex-1 min-w-0 min-h-[44px] py-1.5 px-1 rounded-2xl transition-all ${
                            isActive
                                ? 'bg-orange-500/12 text-orange-700 dark:text-orange-400 scale-[1.03]'
                                : isHome
                                    ? 'text-orange-700 dark:text-orange-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                        }`
                    }
                >
                    <PackageOpen className="w-5 h-5 mb-0.5" aria-hidden="true" />
                    <span className="text-[11px] font-semibold truncate max-w-full text-center">Materiale</span>
                </NavLink>

                {/* 3. Inventar */}
                <NavLink
                    to="/my-inventory"
                    className={({ isActive }) =>
                        `flex flex-col items-center justify-center flex-1 min-w-0 min-h-[44px] py-1.5 px-1 rounded-2xl transition-all ${
                            isActive
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 scale-[1.03]'
                                : isHome
                                    ? 'text-emerald-700 dark:text-emerald-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                        }`
                    }
                >
                    <Wrench className="w-5 h-5 mb-0.5" aria-hidden="true" />
                    <span className="text-[11px] font-semibold truncate max-w-full text-center">Inventar</span>
                </NavLink>

                {/* 4. Acasă (Home) - Centered Floating iOS Liquid Glass Button */}
                <div className="relative flex justify-center w-[68px] shrink-0">
                    <button
                        type="button"
                        onClick={handleHomePress}
                        aria-label="Acasă"
                        style={{
                            background: 'var(--tenant-accent-gradient)',
                            color: 'var(--tenant-accent-fg)',
                            boxShadow: isHome
                                ? '0 10px 24px var(--tenant-accent-shadow), 0 0 0 4px var(--tenant-accent-soft), inset 0 1px 0 rgba(255,255,255,0.45)'
                                : '0 10px 24px var(--tenant-accent-shadow), inset 0 1px 0 rgba(255,255,255,0.45)',
                        }}
                        className={`-mt-7 flex items-center justify-center w-[60px] h-[60px] rounded-full transition-all active:scale-95 border-[3px] border-white/90 dark:border-[#1C1C1E]/90 ${isHome ? 'scale-105' : ''}`}
                    >
                        <Home className="w-7 h-7 drop-shadow-sm" aria-hidden="true" />
                    </button>
                </div>

                {/* 5. Flotă */}
                <NavLink
                    to="/vehicle-cleaning"
                    className={({ isActive }) =>
                        `flex flex-col items-center justify-center flex-1 min-w-0 min-h-[44px] py-1.5 px-1 rounded-2xl transition-all ${
                            isActive
                                ? 'bg-purple-500/12 text-purple-700 dark:text-purple-400 scale-[1.03]'
                                : isHome
                                    ? 'text-purple-700 dark:text-purple-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                        }`
                    }
                >
                    <Car className="w-5 h-5 mb-0.5" aria-hidden="true" />
                    <span className="text-[11px] font-semibold truncate max-w-full text-center">Flotă</span>
                </NavLink>

                {/* 6. Sesizări */}
                <NavLink
                    to="/sesizari"
                    className={({ isActive }) =>
                        `flex flex-col items-center justify-center flex-1 min-w-0 min-h-[44px] py-1.5 px-1 rounded-2xl transition-all ${
                            isActive
                                ? 'bg-red-500/12 text-red-700 dark:text-red-400 scale-[1.03]'
                                : isHome
                                    ? 'text-red-700 dark:text-red-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                        }`
                    }
                >
                    <AlertTriangle className="w-5 h-5 mb-0.5" aria-hidden="true" />
                    <span className="text-[11px] font-semibold truncate max-w-full text-center">Sesizări</span>
                </NavLink>
            </nav>
        </div>
    )
}
