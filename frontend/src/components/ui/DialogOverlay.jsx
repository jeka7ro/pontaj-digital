import { useEffect } from 'react'
import { AlertTriangle, Info, X } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'

export function DialogOverlay() {
    const { dialog, closeDialog } = useUIStore()

    useEffect(() => {
        if (!dialog) return
        const onKeyDown = (e) => {
            if (e.key === 'Escape') closeDialog()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [dialog, closeDialog])

    if (!dialog) return null

    const isDanger = dialog.type === 'danger'

    return (
        <div
            className="fixed inset-0 ui-sheet-backdrop z-[9999] flex items-center justify-center p-4 overscroll-contain motion-safe:animate-in motion-safe:fade-in duration-200"
            onClick={closeDialog}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="ui-dialog-title"
                className="ui-sheet w-full max-w-md overflow-hidden overscroll-contain motion-safe:animate-in motion-safe:zoom-in-95 duration-200"
                onClick={e => e.stopPropagation()}
            >
                <div className={`ui-sheet-header p-6 flex items-start gap-4 ${isDanger ? 'border-red-500/20' : ''}`}>
                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${isDanger ? 'bg-red-500/12 text-red-600 dark:text-red-400' : 'tenant-soft tenant-text'}`}>
                        {isDanger ? <AlertTriangle className="w-6 h-6" aria-hidden="true" /> : <Info className="w-6 h-6" aria-hidden="true" />}
                    </div>
                    <div className="flex-1 min-w-0 mt-0.5">
                        <h3 id="ui-dialog-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">{dialog.title}</h3>
                        <p className="text-slate-600 dark:text-slate-300 mt-1 text-sm leading-relaxed">{dialog.message}</p>
                    </div>
                    <button
                        type="button"
                        onClick={closeDialog}
                        aria-label="Închide"
                        className="-mr-2 -mt-2 min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center text-slate-500 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] hover:text-slate-900 dark:hover:text-white rounded-full transition-colors"
                    >
                        <X className="w-5 h-5" aria-hidden="true" />
                    </button>
                </div>

                <div className="p-4 bg-black/[0.02] dark:bg-white/[0.03] flex gap-3 justify-end border-t border-black/[0.06] dark:border-white/[0.08]">
                    <button
                        type="button"
                        className="ui-btn-secondary min-h-[44px] sm:min-h-[38px] text-sm"
                        onClick={closeDialog}
                    >
                        {dialog.cancelText || 'Anulează'}
                    </button>
                    <button
                        type="button"
                        className={`px-5 py-2 min-h-[44px] sm:min-h-[38px] font-semibold rounded-xl transition-all text-sm ${isDanger ? 'text-white bg-red-500 hover:bg-red-600 shadow-[0_4px_14px_rgba(239,68,68,0.3)]' : 'ui-btn-primary'}`}
                        onClick={async () => {
                            if (dialog.onConfirm) {
                                await dialog.onConfirm()
                            }
                            closeDialog()
                        }}
                    >
                        {dialog.confirmText || 'Confirmă'}
                    </button>
                </div>
            </div>
        </div>
    )
}
