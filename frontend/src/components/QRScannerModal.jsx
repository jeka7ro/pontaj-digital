import React, { useState } from 'react';
import { Scanner } from '@yudiel/react-qr-scanner';

export default function QRScannerModal({ isOpen, onClose, onScanSuccess }) {
    const [error, setError] = useState(null);

    if (!isOpen) return null;

    const handleScan = (detectedCodes) => {
        if (detectedCodes && detectedCodes.length > 0) {
            const code = detectedCodes[0].rawValue;
            if (code.startsWith('pontaj-item:')) {
                const itemId = code.replace('pontaj-item:', '');
                onScanSuccess(itemId);
            } else {
                setError("Codul QR scanat nu este valid pentru aplicația de Logistică.");
                setTimeout(() => setError(null), 3000);
            }
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center ui-sheet-backdrop p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-md overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="ui-sheet-header p-4 flex items-center justify-between">
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <svg className="w-6 h-6 tenant-text" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
                        </svg>
                        Scanează QR
                    </h2>
                    <button 
                        type="button"
                        aria-label="Închide"
                        onClick={onClose}
                        className="p-2 text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full transition-colors focus:outline-none"
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
                
                <div className="relative bg-black aspect-square w-full">
                    <Scanner
                        onScan={handleScan}
                        onError={(err) => setError("Eroare la accesarea camerei: " + err?.message)}
                        components={{
                            audio: false,
                            finder: true
                        }}
                    />
                    
                    {error && (
                        <div className="absolute top-4 left-4 right-4 bg-red-500/90 text-white px-4 py-3 rounded-2xl text-sm shadow-lg animate-fade-in-down backdrop-blur-md">
                            {error}
                        </div>
                    )}
                    
                    <div className="absolute bottom-4 left-0 right-0 flex justify-center pointer-events-none">
                        <div className="bg-black/50 backdrop-blur-md text-white text-sm px-4 py-2 rounded-full border border-white/20 shadow-lg">
                            Încadrează codul QR în centru
                        </div>
                    </div>
                </div>

                <div className="p-4 border-t border-[var(--ui-separator)] bg-[var(--ui-surface-subtle)]">
                    <button
                        type="button"
                        onClick={onClose}
                        className="ui-btn-secondary w-full h-11"
                    >
                        Anulează
                    </button>
                </div>
            </div>
        </div>
    );
}
