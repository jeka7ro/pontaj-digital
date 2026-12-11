import React, { useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';

export default function QRPrintModal({ isOpen, onClose, item }) {
    if (!isOpen || !item) return null;

    const qrValue = `pontaj-item:${item.id}`;

    const handlePrint = () => {
        const printContent = document.getElementById('qr-print-area').innerHTML;
        const originalContent = document.body.innerHTML;

        document.body.innerHTML = printContent;
        window.print();
        document.body.innerHTML = originalContent;
        window.location.reload(); // Quick reset after print
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center ui-sheet-backdrop p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-sm overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="ui-sheet-header p-4 flex items-center justify-between">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">Generează QR</h2>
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
                
                <div className="p-6 flex flex-col items-center">
                    <div id="qr-print-area" className="flex flex-col items-center justify-center p-4 bg-white rounded-2xl border border-black/[0.08]">
                        <QRCodeSVG 
                            value={qrValue} 
                            size={200}
                            level="H"
                            includeMargin={true}
                        />
                        <div className="mt-4 text-center">
                            <h3 className="text-xl font-bold text-gray-900">{item.name}</h3>
                            <p className="text-sm text-gray-500 mt-1">
                                {item.inventory_code || item.model || item.category}
                            </p>
                        </div>
                    </div>
                    
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-6 text-center">
                        Acest cod poate fi printat pe etichete și lipit pe produs.
                    </p>
                </div>

                <div className="p-4 border-t border-[var(--ui-separator)] bg-[var(--ui-surface-subtle)] flex gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="ui-btn-secondary flex-1 h-10"
                    >
                        Închide
                    </button>
                    <button
                        type="button"
                        onClick={handlePrint}
                        className="ui-btn-primary flex-1 h-10"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                        </svg>
                        Printează
                    </button>
                </div>
            </div>
        </div>
    );
}
