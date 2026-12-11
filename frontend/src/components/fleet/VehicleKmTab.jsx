import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Map, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import SearchableSelect from '../SearchableSelect';
import api from '../../lib/api';
import { useUIStore } from '../../store/uiStore';

const VehicleKmTab = ({ vehicleId, sites = [], t }) => {
    const { showToast, showDialog } = useUIStore();
    const [entries, setEntries] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    
    // Pagination & Search
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(10);

    const getTodayBerlin = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
    
    const [form, setForm] = useState({
        date: getTodayBerlin(),
        site_id: '',
        km_driven: '',
        notes: ''
    });

    useEffect(() => {
        if (vehicleId) fetchEntries();
    }, [vehicleId]);

    const fetchEntries = async () => {
        setLoading(true);
        try {
            const res = await api.get(`/admin/fleet/km/${vehicleId}`);
            setEntries(Array.isArray(res.data) ? res.data : []);
        } catch (e) {
            console.error(e);
            showToast(e.response?.data?.detail || "Eroare la încărcarea kilometrilor.", 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            await api.post('/admin/fleet/km', {
                ...form,
                vehicle_id: vehicleId,
                km_driven: parseFloat(form.km_driven),
                site_id: form.site_id || null
            });
            setShowForm(false);
            setForm({
                date: getTodayBerlin(),
                site_id: '',
                km_driven: '',
                notes: ''
            });
            fetchEntries();
        } catch (error) {
            console.error("Error saving km entry", error);
            showToast(error.response?.data?.detail || "Eroare la salvare. Verificați datele introduse.", 'error');
        }
    };

    const handleDelete = (id) => {
        showDialog({
            type: 'danger',
            title: 'Ștergere înregistrare km',
            message: 'Sigur vrei să ștergi această înregistrare?',
            confirmText: 'Șterge',
            cancelText: 'Anulează',
            onConfirm: async () => {
                try {
                    await api.delete(`/admin/fleet/km/${id}`);
                    showToast('Înregistrarea a fost ștearsă.', 'success');
                    fetchEntries();
                } catch (error) {
                    console.error("Error deleting", error);
                    showToast('Eroare la ștergerea înregistrării.', 'error');
                }
            }
        });
    };

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const currentMonthEntries = entries.filter(e => {
        const [y, m] = String(e.date || '').split('-');
        return Number(y) === currentYear && Number(m) === currentMonth;
    });

    const totalKm = currentMonthEntries.reduce((acc, curr) => acc + (Number(curr.km_driven) || 0), 0);

    // Filtering and Pagination
    const filteredEntries = entries.filter(e => {
        const siteName = sites.find(s => s.id === e.site_id)?.name || '';
        const str = `${siteName} ${e.notes || ''}`.toLowerCase();
        return str.includes(search.toLowerCase());
    });
    
    const total = filteredEntries.length;
    const totalPages = rowsPerPage === 9999 ? 1 : Math.ceil(total / rowsPerPage);
    const paginatedEntries = rowsPerPage === 9999 ? filteredEntries : filteredEntries.slice((page - 1) * rowsPerPage, page * rowsPerPage);

    // Reset page on search or row change
    useEffect(() => { setPage(1); }, [search, rowsPerPage]);

    return (
        <div className="space-y-4">
            {!showForm && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <div className="ui-card p-4 rounded-2xl flex items-center gap-4">
                        <div className="tenant-soft border p-3 rounded-2xl tenant-text">
                            <Map className="w-6 h-6" aria-hidden="true" />
                        </div>
                        <div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 font-semibold">Total Kilometri (Luna crt.)</p>
                            <p className="text-lg font-bold text-slate-800 dark:text-slate-100 tabular-nums">{totalKm.toFixed(2)} km</p>
                        </div>
                    </div>
                    <div className="flex items-center justify-end">
                        <button type="button" onClick={() => setShowForm(true)} className="ui-btn-primary w-full md:w-auto h-11 md:h-10 px-5">
                            <Plus className="w-4 h-4" aria-hidden="true" /> Adaugă KM Zilnici
                        </button>
                    </div>
                </div>
            )}

            {showForm && (
                <form onSubmit={handleSave} className="ui-inset-card p-4 rounded-2xl space-y-4">
                    <h3 className="font-bold text-slate-800 dark:text-slate-100">Adaugă înregistrare kilometri</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label htmlFor="km-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Data</label>
                            <input id="km-date" type="date" required value={form.date} onChange={e => setForm({...form, date: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]" />
                        </div>
                        <div>
                            <label htmlFor="km-site-select" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Șantier (Opțional)</label>
                            <SearchableSelect
                                id="km-site-select"
                                hideSearch={false}
                                value={form.site_id}
                                onChange={(val) => setForm({ ...form, site_id: val })}
                                placeholder="-- Fără Șantier --"
                                emptyLabel="-- Fără Șantier --"
                                searchPlaceholder="Caută șantier..."
                                options={sites.map(s => ({ value: s.id, label: s.name }))}
                            />
                        </div>
                        <div>
                            <label htmlFor="km-driven" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Km Parcurși</label>
                            <input id="km-driven" type="number" step="0.1" inputMode="decimal" required value={form.km_driven} onChange={e => setForm({...form, km_driven: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm tabular-nums outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]" />
                        </div>
                    </div>
                    
                    <div>
                        <label htmlFor="km-notes" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Observații</label>
                        <textarea id="km-notes" rows="2" value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]"></textarea>
                    </div>

                    <div className="flex justify-end gap-3 pt-2 border-t border-[var(--ui-separator)]">
                        <button type="button" onClick={() => setShowForm(false)} className="ui-btn-secondary h-10 px-5">Anulează</button>
                        <button type="submit" className="ui-btn-primary h-10 px-5">Salvează</button>
                    </div>
                </form>
            )}

            {/* SEARCH BAR */}
            <div className="relative mb-3">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 z-[1]" aria-hidden="true" />
                <input
                    className="glass-input border border-black/[0.12] dark:border-white/[0.14] w-full outline-none focus:border-[var(--tenant-accent)] bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 rounded-full pl-9 pr-24 py-2 text-sm"
                    placeholder="Caută înregistrare..."
                    aria-label="Caută înregistrare"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                />
                {search && (
                    <div
                        style={{ background: 'var(--tenant-accent)', color: 'var(--tenant-accent-fg)' }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap tabular-nums"
                    >
                        {filteredEntries.length} / {entries.length}
                    </div>
                )}
            </div>

            <div className="ui-card rounded-2xl overflow-hidden">
                <div tabIndex={0} role="region" aria-label="Tabel kilometri zilnici" className="overflow-x-auto focus:outline-none">
                    <table className="apple-table w-full text-left text-sm whitespace-nowrap">
                        <thead>
                            <tr>
                                <th scope="col" className="p-3 font-semibold text-center w-12">Nr.</th>
                                <th scope="col" className="p-3 font-semibold">Data</th>
                                <th scope="col" className="p-3 font-semibold">Șantier</th>
                                <th scope="col" className="p-3 font-semibold text-right">Km Parcurși</th>
                                <th scope="col" className="p-3 font-semibold">Observații</th>
                                <th scope="col" className="p-3 font-semibold text-right">Acțiuni</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ui-separator)]">
                            {loading && entries.length === 0 ? (
                                <tr><td colSpan="6" className="p-8 text-center text-slate-500 dark:text-slate-400">Se încarcă datele...</td></tr>
                            ) : paginatedEntries.length === 0 ? (
                                <tr><td colSpan="6" className="p-8 text-center text-slate-500 dark:text-slate-400">Niciun kilometru înregistrat.</td></tr>
                            ) : paginatedEntries.map((entry, index) => (
                                <tr key={entry.id} className="transition-colors">
                                    <td className="p-3 font-medium text-center text-slate-500 dark:text-slate-400 tabular-nums text-[13px]">
                                        {(page - 1) * rowsPerPage + index + 1}
                                    </td>
                                    <td className="p-3 font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{new Date(entry.date).toLocaleDateString()}</td>
                                    <td className="p-3 text-slate-700 dark:text-slate-300">{sites.find(s => s.id === entry.site_id)?.name || '-'}</td>
                                    <td className="p-3 text-right font-bold tenant-text tabular-nums">{entry.km_driven} km</td>
                                    <td className="p-3 text-slate-500 dark:text-slate-400 truncate max-w-xs">{entry.notes || '-'}</td>
                                    <td className="p-3 text-right">
                                        <button type="button" onClick={() => handleDelete(entry.id)} aria-label="Șterge înregistrarea" className="inline-flex min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] items-center justify-center p-1.5 text-slate-500 hover:text-red-500 rounded-2xl hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors">
                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* FOOTER PAGINARE */}
                <div className="px-4 py-3 border-t border-[var(--ui-separator)] flex flex-wrap items-center justify-between gap-3 bg-[var(--ui-surface-subtle)] dark:bg-white/[0.03]">
                    <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-300">
                        <span className="whitespace-nowrap flex items-center gap-2">
                            Afișează
                            <select value={rowsPerPage} onChange={e => setRowsPerPage(Number(e.target.value))} aria-label="Rânduri pe pagină" className="bg-[var(--ui-surface)] border border-[var(--ui-separator-strong)] text-slate-800 dark:text-slate-100 rounded-full px-3 py-1 outline-none focus:border-[var(--tenant-accent)]">
                                <option value={10}>10</option>
                                <option value={15}>15</option>
                                <option value={25}>25</option>
                                <option value={50}>50</option>
                                <option value={9999}>Toți</option>
                            </select>
                        </span>
                        <span className="whitespace-nowrap">Total: <strong className="text-slate-800 dark:text-slate-100 tabular-nums">{total}</strong></span>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                        <span className="whitespace-nowrap tabular-nums">Pagina {page} din {totalPages || 1}</span>
                        <button type="button" aria-label="Pagina anterioară" className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center p-1 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-50 transition-colors text-slate-600 dark:text-slate-300" onClick={() => setPage(p => p - 1)} disabled={page === 1}><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
                        <button type="button" aria-label="Pagina următoare" className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center p-1 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-50 transition-colors text-slate-600 dark:text-slate-300" onClick={() => setPage(p => p + 1)} disabled={page === totalPages || totalPages === 0}><ChevronRight className="w-4 h-4" aria-hidden="true" /></button>
                    </div>
                </div>
            </div>

        </div>
    );
};

export default VehicleKmTab;
