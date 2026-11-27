import { useUIStore } from '../../store/uiStore'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

export function ToastOverlay() {
    const { toast } = useUIStore()

    if (!toast) return null

    const typeConfig = {
        success: {
            badgeBg: 'color-mix(in oklch, var(--status-ok) 14%, transparent)',
            badgeColor: 'var(--status-ok)',
            icon: <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
        },
        error: {
            badgeBg: 'color-mix(in oklch, var(--status-danger) 14%, transparent)',
            badgeColor: 'var(--status-danger)',
            icon: <AlertCircle className="w-4 h-4" aria-hidden="true" />
        },
        info: {
            badgeBg: 'var(--tenant-accent-soft)',
            badgeColor: 'var(--tenant-accent-text)',
            icon: <Info className="w-4 h-4" aria-hidden="true" />
        }
    }

    const config = typeConfig[toast.type] || typeConfig.info

    return (
        <div
            role="status"
            aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
            className="fixed top-24 right-4 sm:right-6 z-[9999] max-w-[calc(100vw-2rem)] sm:max-w-sm w-full motion-safe:animate-in motion-safe:slide-in-from-top-5 motion-safe:fade-in duration-300"
        >
            <div className="ui-glass-popover flex items-start gap-3 p-3.5 rounded-2xl w-full text-[var(--ui-label)]">
                <div
                    className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                    style={{ backgroundColor: config.badgeBg, color: config.badgeColor }}
                >
                    {config.icon}
                </div>
                <div className="flex-1 min-w-0 text-sm font-medium pr-1 whitespace-pre-wrap break-words pt-0.5">
                    {typeof toast.message === 'string' ? toast.message : JSON.stringify(toast.message)}
                </div>
                <button
                    type="button"
                    onClick={() => useUIStore.setState({ toast: null })}
                    aria-label="Închide notificarea"
                    className="shrink-0 -mr-1 -mt-0.5 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 rounded-full transition-colors text-[var(--ui-label-secondary)] hover:text-[var(--ui-label)]"
                >
                    <X className="w-4 h-4" aria-hidden="true" />
                </button>
            </div>
        </div>
    )
}
