import React, { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { ro } from 'date-fns/locale';
import { Search, Image as ImageIcon, Sparkles, X, ChevronRight, ChevronLeft, Download, ZoomIn, Trash2, AlertTriangle } from 'lucide-react';
import api from '../../lib/api';
import { useUIStore } from '../../store/uiStore';
import { resolveMediaUrl } from '../../lib/media';

export default function AdminVehicleCleaning({ vehicleId, vehicleName }) {
    const { showToast } = useUIStore();
    const [sessions, setSessions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedSession, setSelectedSession] = useState(null);
    const [lightboxIndex, setLightboxIndex] = useState(null);
    const [page, setPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [deleteSessionId, setDeleteSessionId] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);

    const getSessionPhotos = (session) => {
        if (!session) return [];
        const ext = Object.entries(session.photos?.exterior || {}).map(([k, u]) => ({ title: `Exterior - ${k.replace('_', ' ')}`, url: u }));
        const int = Object.entries(session.photos?.interior || {}).map(([k, u]) => ({ title: `Interior - ${k.replace('_', ' ')}`, url: u }));
        return [...ext, ...int];
    };
    
    const currentPhotos = getSessionPhotos(selectedSession);

    // Keyboard navigation for lightbox
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (lightboxIndex === null) return;
            
            if (e.key === 'ArrowLeft' && lightboxIndex > 0) {
                setLightboxIndex(prev => prev - 1);
            } else if (e.key === 'ArrowRight' && lightboxIndex < currentPhotos.length - 1) {
                setLightboxIndex(prev => prev + 1);
            } else if (e.key === 'Escape') {
                setLightboxIndex(null);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [lightboxIndex, currentPhotos.length]);

    useEffect(() => {
        fetchSessions();
    }, []);

    const fetchSessions = async () => {
        try {
            const res = await api.get('/admin/vehicle-cleaning');
            setSessions(res.data);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const handleDeleteClick = (e, sessionId) => {
        e.stopPropagation();
        setDeleteSessionId(sessionId);
    };

    const confirmDelete = async () => {
        if (!deleteSessionId) return;
        setIsDeleting(true);
        try {
            await api.delete(`/admin/vehicle-cleaning/${deleteSessionId}`);
            setSessions(sessions.filter(s => s.id !== deleteSessionId));
            setDeleteSessionId(null);
        } catch (err) {
            console.error('Error deleting session:', err);
            showToast('A apărut o eroare la ștergerea dosarului.', 'error');
        } finally {
            setIsDeleting(false);
        }
    };

    const filteredSessions = sessions.filter(s => {
        if (vehicleId) {
            // Check if backend returned vehicle_id
            if (s.vehicle_id !== undefined) {
                if (String(s.vehicle_id) !== String(vehicleId)) return false;
            } else if (vehicleName) {
                // Fallback for old backend that doesn't return vehicle_id
                if (s.vehicle_name !== vehicleName) return false;
            }
        }
        
        const q = searchQuery.toLowerCase();
        return (s.vehicle_name || '').toLowerCase().includes(q) ||
               (s.vehicle_plate || '').toLowerCase().includes(q) ||
               (s.user_name || '').toLowerCase().includes(q);
    });

    const paginatedSessions = filteredSessions.slice((page - 1) * rowsPerPage, page * rowsPerPage);
    const totalPages = Math.ceil(filteredSessions.length / rowsPerPage);

    if (loading) {
        return <div className="p-8 flex justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>;
    }

    return (
        <div className={vehicleId ? '' : 'p-4 md:p-8 max-w-7xl mx-auto'}>
            {!vehicleId && (
                <div className="mb-5">
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Curățenie Auto</h1>
                </div>
            )}
            <div className="ui-card shadow-sm overflow-hidden rounded-3xl">
            {!vehicleId && (
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 border-b border-[var(--ui-separator)]">
                    <div className="relative w-full sm:w-64">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Caută mașină sau șofer..."
                            value={searchQuery}
                            onChange={(e) => {setSearchQuery(e.target.value); setPage(1);}}
                            className={`w-full pl-9 h-10 border border-slate-200 dark:border-slate-700 rounded-full text-sm outline-none focus:border-blue-400 dark:bg-slate-800 dark:text-white ${searchQuery ? 'pr-20' : 'pr-4'}`}
                        />
                        {searchQuery && (
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 bg-blue-600 text-white rounded-full px-2.5 py-0.5 text-[11px] font-bold">
                                {filteredSessions.length} / {sessions.length}
                            </div>
                        )}
                    </div>
                </div>
            )}

            <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-700 text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                            <th className="p-4 w-12 text-center">Nr.</th>
                            <th className="p-4">Dată</th>
                            {!vehicleId && <th className="p-4">Vehicul</th>}
                            <th className="p-4">Șofer</th>
                            <th className="p-4">Status / Poze</th>
                            <th className="p-4 text-right">Acțiuni</th>
                        </tr>
                    </thead>
                    <tbody className="text-sm divide-y divide-slate-100 dark:divide-slate-700/50">
                        {filteredSessions.length === 0 ? (
                            <tr>
                                <td colSpan="6" className="p-8 text-center text-slate-500">
                                    <Sparkles className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                                    Nicio înregistrare găsită.
                                </td>
                            </tr>
                        ) : (
                            paginatedSessions.map((session, index) => (
                                <tr key={session.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer" onClick={() => setSelectedSession(session)}>
                                    <td className="p-4 text-center text-slate-500 dark:text-slate-400 text-sm font-medium">
                                        {(page - 1) * rowsPerPage + index + 1}
                                    </td>
                                    <td className="p-4">
                                        <div className="font-medium text-slate-900 dark:text-white">
                                            {format(new Date(session.created_at), "dd MMM yyyy", { locale: ro })}
                                        </div>
                                        <div className="text-xs text-slate-500">
                                            {format(new Date(session.created_at), "HH:mm")}
                                        </div>
                                    </td>
                                    {!vehicleId && (
                                        <td className="p-4">
                                            <div className="font-semibold text-slate-900 dark:text-white">{session.vehicle_name}</div>
                                            <div className="text-slate-500">{session.vehicle_plate}</div>
                                        </td>
                                    )}
                                    <td className="p-4">
                                        <div className="font-medium text-slate-700 dark:text-slate-300">{session.user_name}</div>
                                    </td>
                                    <td className="p-4">
                                        <div className="flex items-center gap-2 group">
                                            <div className="flex -space-x-2">
                                                {Object.values(session.photos?.exterior || {}).slice(0,2).map((url, i) => (
                                                    <img key={`ext-${i}`} src={resolveMediaUrl(url)} alt="" className="w-8 h-8 rounded-xl border-2 border-white dark:border-zinc-800 object-cover bg-[var(--ui-surface-subtle)]" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                                                ))}
                                                {Object.values(session.photos?.interior || {}).slice(0,2).map((url, i) => (
                                                    <img key={`int-${i}`} src={resolveMediaUrl(url)} alt="" className="w-8 h-8 rounded-xl border-2 border-white dark:border-zinc-800 object-cover bg-[var(--ui-surface-subtle)]" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                                                ))}
                                            </div>
                                            <span className="text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2 py-1 rounded-full group-hover:bg-blue-100 dark:group-hover:bg-blue-900/50 transition-colors">
                                                Verifică dosar
                                            </span>
                                        </div>
                                    </td>
                                    <td className="p-4 text-right">
                                        <div className="flex items-center justify-end gap-2">
                                            <button 
                                                className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg text-sm font-medium transition-colors pointer-events-none"
                                            >
                                                Vezi poze <ChevronRight className="w-4 h-4" />
                                            </button>
                                            <button
                                                onClick={(e) => handleDeleteClick(e, session.id)}
                                                className="p-1.5 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors cursor-pointer relative z-10"
                                                title="Șterge dosar"
                                            >
                                                <Trash2 className="w-5 h-5" />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center justify-between gap-4 rounded-b-3xl">
                <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
                    <span className="whitespace-nowrap">
                        Afișează{' '}
                        <select 
                            value={rowsPerPage} 
                            onChange={e => {setRowsPerPage(Number(e.target.value)); setPage(1);}} 
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full px-2 py-0.5 outline-none focus:border-blue-400"
                        >
                            <option value={10}>10</option>
                            <option value={15}>15</option>
                            <option value={25}>25</option>
                            <option value={50}>50</option>
                            <option value={9999}>Toți</option>
                        </select>
                    </span>
                    <span className="whitespace-nowrap">Total înregistrări: <strong className="text-slate-900 dark:text-white">{filteredSessions.length}</strong></span>
                </div>
                <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                    <span className="whitespace-nowrap mr-2">Pagina {page} din {totalPages || 1}</span>
                    <button 
                        className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors" 
                        onClick={() => setPage(p => p - 1)} 
                        disabled={page === 1}
                    >
                        <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button 
                        className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors" 
                        onClick={() => setPage(p => p + 1)} 
                        disabled={page === totalPages || totalPages === 0}
                    >
                        <ChevronRight className="w-5 h-5" />
                    </button>
                </div>
            </div>

            {/* Photo Viewer Modal */}
            {selectedSession && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 ui-sheet-backdrop overflow-y-auto overscroll-contain" onClick={() => setSelectedSession(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-4xl overflow-hidden my-auto" onClick={e => e.stopPropagation()}>
                        <div className="ui-sheet-header flex items-center justify-between p-4 sm:p-6">
                            <div>
                                <h3 className="text-lg font-bold text-[var(--ui-label)] flex items-center gap-2">
                                    <Sparkles className="w-5 h-5 text-blue-500" />
                                    Dosar Curățenie: {selectedSession.vehicle_name}
                                </h3>
                                <p className="text-sm text-[var(--ui-label-secondary)] mt-1">
                                    Trimis de {selectedSession.user_name} la {format(new Date(selectedSession.created_at), "dd MMMM yyyy, HH:mm", { locale: ro })}
                                </p>
                            </div>
                            <button
                                type="button"
                                aria-label="Închide"
                                onClick={() => setSelectedSession(null)}
                                className="p-2 text-slate-400 hover:text-[var(--ui-label)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full transition-colors"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>
                        
                        <div className="p-4 sm:p-6 max-h-[70vh] overflow-y-auto space-y-8">
                            {/* Exterior Photos */}
                            <div>
                                <h4 className="font-semibold text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
                                    <ImageIcon className="w-4 h-4" /> Exterior
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                                    {Object.entries(selectedSession.photos?.exterior || {}).map(([key, url]) => (
                                        <div key={key} className="space-y-2">
                                            <button onClick={() => setLightboxIndex(currentPhotos.findIndex(p => p.url === url))} className="block w-full relative group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 aspect-square focus:outline-none focus:ring-2 focus:ring-blue-500">
                                                <img src={url} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                                    <ZoomIn className="text-white opacity-0 group-hover:opacity-100 w-8 h-8" />
                                                </div>
                                            </button>
                                            <p className="text-xs text-center font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">{key.replace('_', ' ')}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            
                            {/* Interior Photos */}
                            <div>
                                <h4 className="font-semibold text-slate-700 dark:text-slate-300 mb-4 flex items-center gap-2">
                                    <ImageIcon className="w-4 h-4" /> Interior
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                    {Object.entries(selectedSession.photos?.interior || {}).map(([key, url]) => (
                                        <div key={key} className="space-y-2">
                                            <button onClick={() => setLightboxIndex(currentPhotos.findIndex(p => p.url === url))} className="block w-full relative group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 aspect-[4/3] focus:outline-none focus:ring-2 focus:ring-blue-500">
                                                <img src={url} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                                                    <ZoomIn className="text-white opacity-0 group-hover:opacity-100 w-8 h-8" />
                                                </div>
                                            </button>
                                            <p className="text-xs text-center font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">{key.replace('_', ' ')}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {deleteSessionId && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 ui-sheet-backdrop overscroll-contain" onClick={() => !isDeleting && setDeleteSessionId(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="p-6">
                            <div className="flex items-center gap-4 mb-4">
                                <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center shrink-0">
                                    <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold text-[var(--ui-label)]">Ștergere dosar curățenie</h3>
                                    <p className="text-sm text-[var(--ui-label-secondary)] mt-1">Ești sigur că vrei să ștergi acest dosar? Acțiunea este ireversibilă și pozele vor dispărea din istoric.</p>
                                </div>
                            </div>
                            <div className="flex items-center justify-end gap-3 mt-6">
                                <button
                                    type="button"
                                    onClick={() => setDeleteSessionId(null)}
                                    disabled={isDeleting}
                                    className="ui-btn-secondary disabled:opacity-50"
                                >
                                    Anulează
                                </button>
                                <button
                                    onClick={confirmDelete}
                                    disabled={isDeleting}
                                    className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors flex items-center gap-2 disabled:opacity-50"
                                >
                                    {isDeleting ? (
                                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                    ) : (
                                        <Trash2 className="w-4 h-4" />
                                    )}
                                    Șterge definitiv
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Fullscreen Lightbox */}
            {lightboxIndex !== null && currentPhotos.length > 0 && (
                <div className="fixed inset-0 z-[60] bg-black/95 flex flex-col" onClick={() => setLightboxIndex(null)}>
                    <div className="flex justify-between items-center p-4 text-white" onClick={e => e.stopPropagation()}>
                        <div className="text-sm font-medium">
                            {lightboxIndex + 1} / {currentPhotos.length} - {currentPhotos[lightboxIndex].title}
                        </div>
                        <div className="flex items-center gap-4">
                            <a href={currentPhotos[lightboxIndex].url} target="_blank" rel="noreferrer" className="p-2 hover:bg-white/10 rounded-full transition-colors" title="Descarcă originalul">
                                <Download className="w-5 h-5" />
                            </a>
                            <button onClick={() => setLightboxIndex(null)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                                <X className="w-6 h-6" />
                            </button>
                        </div>
                    </div>
                    
                    <div className="flex-1 flex items-center justify-center relative px-4 sm:px-16" onClick={e => e.stopPropagation()}>
                        {lightboxIndex > 0 && (
                            <button onClick={() => setLightboxIndex(lightboxIndex - 1)} className="absolute left-2 sm:left-4 p-2 sm:p-3 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors">
                                <ChevronLeft className="w-6 h-6 sm:w-8 sm:h-8" />
                            </button>
                        )}
                        
                        <img 
                            src={currentPhotos[lightboxIndex].url} 
                            className="max-w-full max-h-[85vh] object-contain select-none shadow-2xl" 
                            alt={currentPhotos[lightboxIndex].title} 
                        />
                        
                        {lightboxIndex < currentPhotos.length - 1 && (
                            <button onClick={() => setLightboxIndex(lightboxIndex + 1)} className="absolute right-2 sm:right-4 p-2 sm:p-3 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors">
                                <ChevronRight className="w-6 h-6 sm:w-8 sm:h-8" />
                            </button>
                        )}
                    </div>
                </div>
            )}
            </div>
        </div>
    );
}
