import { create } from 'zustand'

export const useUIStore = create((set) => ({
    dialog: null, // { title, message, onConfirm, onCancel, type: 'danger'|'info'|'warning', confirmText, cancelText }
    toast: null, // { message, type: 'success'|'error'|'info' }
    
    showDialog: (options) => set({ dialog: options }),
    openDialog: (options) => set({ dialog: options }),
    closeDialog: () => set({ dialog: null }),
    
    showToast: (message, type = 'info') => {
        const toastTypes = ['success', 'error', 'info', 'warning']
        const isSwapped = toastTypes.includes(message) && typeof type === 'string' && !toastTypes.includes(type)
        const resolvedMessage = isSwapped ? type : message
        const resolvedType = isSwapped ? message : type
        set({ toast: { message: resolvedMessage, type: resolvedType } })
        setTimeout(() => {
            set((state) => {
                // Only clear if the toast hasn't been replaced
                if (state.toast?.message === resolvedMessage) {
                    return { toast: null }
                }
                return state
            })
        }, 4000)
    }
}))
