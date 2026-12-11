import React, { useState, useEffect } from 'react';
import Autocomplete from 'react-google-autocomplete';
import { Plus, Trash2, FileText, Search, ChevronLeft, ChevronRight, Paperclip, X } from 'lucide-react';
import { formatAmount, groupCostsByCurrency, normalizeCurrency } from './currencyUtils';
import SearchableSelect from '../SearchableSelect';
import api from '../../lib/api';
import { useUIStore } from '../../store/uiStore';

const VehicleFuelTab = ({ vehicleId, sites = [], t }) => {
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
        time: '',
        supplier: 'DKV',
        fuel_card: '',
        country: 'România',
        city: '',
        liters: '',
        total_cost: '',
        currency: 'EUR',
        site_id: '',
        notes: ''
    });

    const [receiptFile, setReceiptFile] = useState(null);

    useEffect(() => {
        if (vehicleId) {
            fetchEntries();
        }
    }, [vehicleId]);

    const fetchEntries = async () => {
        setLoading(true);
        try {
            const res = await api.get(`/admin/fleet/fuel/${vehicleId}`);
            setEntries(Array.isArray(res.data) ? res.data : []);
        } catch (e) {
            console.error(e);
            const detail = e.response?.data?.detail;
            showToast(detail || "Eroare la încărcarea alimentărilor.", 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            const res = await api.post('/admin/fleet/fuel', {
                ...form,
                vehicle_id: vehicleId,
                liters: parseFloat(form.liters),
                total_cost: parseFloat(form.total_cost),
                currency: normalizeCurrency(form.currency),
                site_id: form.site_id || null
            });

            const entry = res.data;
            if (receiptFile && entry?.id) {
                const formData = new FormData();
                formData.append('file', receiptFile);
                try {
                    await api.post(`/admin/fleet/fuel/${entry.id}/upload-receipt`, formData, {
                        headers: { 'Content-Type': 'multipart/form-data' }
                    });
                } catch {
                    showToast("Alimentarea a fost salvată, dar încărcarea bonului a eșuat.", 'warning');
                }
            }
            setShowForm(false);
            setForm({
                date: getTodayBerlin(),
                time: '',
                supplier: 'DKV',
                fuel_card: '',
                country: 'România',
                city: '',
                liters: '',
                total_cost: '',
                currency: 'EUR',
                site_id: '',
                notes: ''
            });
            setReceiptFile(null);
            fetchEntries();
        } catch (error) {
            console.error("Error saving fuel entry", error);
            showToast(error.response?.data?.detail || "Eroare la salvare. Verificați datele introduse.", 'error');
        }
    };

    const handleDelete = (id) => {
        showDialog({
            type: 'danger',
            title: 'Ștergere alimentare',
            message: 'Sigur vrei să ștergi această alimentare?',
            confirmText: 'Șterge',
            cancelText: 'Anulează',
            onConfirm: async () => {
                try {
                    await api.delete(`/admin/fleet/fuel/${id}`);
                    showToast('Alimentarea a fost ștearsă.', 'success');
                    fetchEntries();
                } catch (error) {
                    console.error("Error deleting", error);
                    showToast('Eroare la ștergerea alimentării.', 'error');
                }
            }
        });
    };

    // Parse YYYY-MM cleanly in local month/year without UTC date-shift issues
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const currentMonthEntries = entries.filter(e => {
        const [y, m] = String(e.date || '').split('-');
        return Number(y) === currentYear && Number(m) === currentMonth;
    });

    const totalLiters = currentMonthEntries.reduce((acc, curr) => acc + (Number(curr.liters) || 0), 0);
    const currentMonthCostByCurrency = groupCostsByCurrency(currentMonthEntries);

    // Filtering and Pagination
    const filteredEntries = entries.filter(e => {
        const str = `${e.supplier || ''} ${e.city || ''} ${e.country || ''} ${e.fuel_card || ''} ${e.notes || ''} ${e.currency || ''}`.toLowerCase();
        return str.includes(search.toLowerCase());
    });

    const filteredTotalLiters = filteredEntries.reduce((acc, curr) => acc + (Number(curr.liters) || 0), 0);
    const filteredCostByCurrency = groupCostsByCurrency(filteredEntries);

    const total = filteredEntries.length;
    const totalPages = rowsPerPage === 9999 ? 1 : Math.ceil(total / rowsPerPage);
    const paginatedEntries = rowsPerPage === 9999 ? filteredEntries : filteredEntries.slice((page - 1) * rowsPerPage, page * rowsPerPage);

    // Reset page on search or row change
    useEffect(() => { setPage(1); }, [search, rowsPerPage]);

    return (
        <div className="space-y-4">
            {!showForm && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                    <div className="ui-card p-4 rounded-2xl flex items-center justify-between min-w-0">
                        <div className="min-w-0">
                            <p className="text-xs text-slate-600 dark:text-slate-400 font-semibold mb-1">Total Litri (Luna crt.)</p>
                            <p className="text-lg font-bold text-slate-800 dark:text-slate-100 tabular-nums">{formatAmount(totalLiters)} L</p>
                        </div>
                    </div>
                    <div className="ui-card p-4 rounded-2xl flex items-center justify-between min-w-0">
                        <div className="min-w-0 w-full">
                            <p className="text-xs text-slate-600 dark:text-slate-400 font-semibold mb-1">Total Cost (Luna crt.)</p>
                            {currentMonthCostByCurrency.length > 0 ? (
                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5" data-testid="fuel-monthly-costs-by-currency">
                                    {currentMonthCostByCurrency.map(([curr, amt]) => (
                                        <span key={curr} className="inline-flex items-baseline gap-1 text-lg font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                            <span>{formatAmount(amt)}</span>
                                            <span className="text-xs font-bold uppercase tenant-text">{curr}</span>
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-lg font-bold text-slate-500 dark:text-slate-400 tabular-nums">0,00</p>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center justify-end">
                        <button type="button" onClick={() => setShowForm(true)} className="ui-btn-primary w-full md:w-auto h-11 md:h-10 px-5">
                            <Plus className="w-4 h-4" aria-hidden="true" /> Adaugă alimentare
                        </button>
                    </div>
                </div>
            )}

            {showForm && (
                <form onSubmit={handleSave} className="ui-inset-card p-4 rounded-2xl space-y-4">
                    <h3 className="font-bold text-slate-800 dark:text-slate-100">Adaugă alimentare nouă</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                        <div>
                            <label htmlFor="fuel-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Data</label>
                            <input id="fuel-date" type="date" required value={form.date} onChange={e => setForm({...form, date: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]" />
                        </div>
                        <div>
                            <label htmlFor="fuel-time" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Ora</label>
                            <input id="fuel-time" type="time" value={form.time} onChange={e => setForm({...form, time: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]" />
                        </div>
                        <div>
                            <label htmlFor="fuel-supplier" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Furnizor</label>
                            <SearchableSelect
                                id="fuel-supplier"
                                showEmptyOption={false}
                                allowClear={false}
                                value={form.supplier}
                                onChange={(val) => setForm({ ...form, supplier: val })}
                                placeholder="Furnizor"
                                searchPlaceholder="Caută furnizor..."
                                options={['DKV', 'OMV', 'Petrom', 'Rompetrol', 'Lukoil', 'Altul'].map(s => ({ value: s, label: s }))}
                            />
                        </div>
                        <div>
                            <label htmlFor="fuel-card" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Card</label>
                            <input id="fuel-card" type="text" value={form.fuel_card} onChange={e => setForm({...form, fuel_card: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]" placeholder="1234 5678..." />
                        </div>
                        <div className="sm:col-span-2">
                            <label htmlFor="fuel-location" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Locație (Adresă / Oraș / Benzinărie)</label>
                            <Autocomplete
                                id="fuel-location"
                                apiKey={import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ""}
                                onPlaceSelected={(place) => {
                                    let city = "";
                                    let country = "";

                                    if (place.address_components) {
                                        place.address_components.forEach(component => {
                                            const types = component.types;
                                            if (types.includes("locality")) city = component.long_name;
                                            if (types.includes("administrative_area_level_2") && !city) city = component.long_name;
                                            if (types.includes("country")) country = component.long_name;
                                        });
                                    }

                                    if (!city && place.name) city = place.name;

                                    setForm({
                                        ...form,
                                        city: city || form.city,
                                        country: country || form.country
                                    });
                                }}
                                options={{
                                    types: ['establishment', 'geocode'],
                                    fields: ['address_components', 'formatted_address', 'name']
                                }}
                                defaultValue={form.city ? `${form.city}, ${form.country}` : ''}
                                placeholder="Caută locație..."
                                className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]"
                            />
                        </div>
                        <div>
                            <label htmlFor="fuel-liters" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Litri</label>
                            <input id="fuel-liters" type="number" step="0.01" inputMode="decimal" required value={form.liters} onChange={e => setForm({...form, liters: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)] tabular-nums" />
                        </div>
                        <div>
                            <label htmlFor="fuel-total-cost" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Total Cost</label>
                            <div className="flex gap-2">
                                <input id="fuel-total-cost" type="number" step="0.01" inputMode="decimal" required value={form.total_cost} onChange={e => setForm({...form, total_cost: e.target.value})} className="glass-input flex-1 min-w-0 px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)] tabular-nums" placeholder="Ex: 50.5" />
                                <div className="w-28 shrink-0">
                                    <SearchableSelect
                                        id="fuel-currency"
                                        showEmptyOption={false}
                                        allowClear={false}
                                        value={form.currency}
                                        onChange={(val) => setForm({...form, currency: val})}
                                        placeholder="Monedă"
                                        searchPlaceholder="Caută monedă..."
                                        triggerClassName="!rounded-2xl"
                                        options={[
                                            { value: 'EUR', label: 'EUR' },
                                            { value: 'RON', label: 'RON' },
                                            { value: 'HUF', label: 'HUF' },
                                        ]}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div>
                        <label htmlFor="fuel-site" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Șantier (Opțional)</label>
                        <SearchableSelect
                            id="fuel-site"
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
                        <label htmlFor="fuel-notes" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Observații</label>
                        <textarea id="fuel-notes" rows="2" value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]"></textarea>
                    </div>

                    <div>
                        <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Poză Bon</span>
                        <label className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-[#2c2c2e] border border-black/[0.12] dark:border-white/[0.14] hover:border-[var(--tenant-accent)] rounded-2xl cursor-pointer transition-colors text-sm text-slate-600 dark:text-slate-300 w-full">
                            <Paperclip className="w-4 h-4 tenant-text shrink-0" aria-hidden="true" />
                            <span className="truncate flex-1">{receiptFile ? receiptFile.name : 'Atașează document/poză...'}</span>
                            <input type="file" accept="image/*,.pdf" onChange={e => setReceiptFile(e.target.files[0])} className="hidden" />
                        </label>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-[var(--ui-separator)] mt-4">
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
                    placeholder="Caută alimentare..."
                    aria-label="Caută alimentare"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                />
                {search && (
                    <div
                        style={{ background: 'var(--tenant-accent)', color: 'var(--tenant-accent-fg)' }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                    >
                        <span className="tabular-nums">{filteredEntries.length} / {entries.length}</span>
                        <button
                            type="button"
                            onClick={() => setSearch('')}
                            aria-label="Șterge căutarea"
                            className="p-0.5 hover:opacity-80 rounded-full transition-opacity"
                        >
                            <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                    </div>
                )}
            </div>

            <div className="ui-card rounded-2xl overflow-hidden">
                <div tabIndex={0} role="region" aria-label="Tabel alimentări vehicul" className="overflow-x-auto focus:outline-none">
                    <table className="apple-table w-full text-left text-sm whitespace-nowrap">
                        <thead>
                            <tr>
                                <th scope="col" className="p-3 font-semibold text-center w-12">Nr.</th>
                                <th scope="col" className="p-3 font-semibold">Data / Ora</th>
                                <th scope="col" className="p-3 font-semibold">Furnizor</th>
                                <th scope="col" className="p-3 font-semibold">Locație</th>
                                <th scope="col" className="p-3 font-semibold text-right">Litri</th>
                                <th scope="col" className="p-3 font-semibold text-right">Cost</th>
                                <th scope="col" className="p-3 font-semibold text-center">Bon</th>
                                <th scope="col" className="p-3 font-semibold text-right">Acțiuni</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ui-separator)]">
                            {loading && entries.length === 0 ? (
                                <tr><td colSpan="8" className="p-8 text-center text-slate-500 dark:text-slate-400">Se încarcă datele...</td></tr>
                            ) : paginatedEntries.length === 0 ? (
                                <tr><td colSpan="8" className="p-8 text-center text-slate-500 dark:text-slate-400">Nicio alimentare găsită.</td></tr>
                            ) : paginatedEntries.map((entry, index) => (
                                <tr key={entry.id} className="transition-colors">
                                    <td className="p-3 font-medium text-center text-slate-500 dark:text-slate-400 tabular-nums text-[13px]">
                                        {(page - 1) * rowsPerPage + index + 1}
                                    </td>
                                    <td className="p-3">
                                        <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{new Date(entry.date).toLocaleDateString()}</p>
                                        {entry.time && <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{entry.time.substring(0,5)}</p>}
                                    </td>
                                    <td className="p-3">
                                        <span className="font-semibold text-slate-700 dark:text-slate-200">{entry.supplier}</span>
                                        {entry.fuel_card && <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">Card: {entry.fuel_card}</p>}
                                    </td>
                                    <td className="p-3 text-slate-600 dark:text-slate-300">
                                        {entry.city || entry.country ? `${entry.city || ''} ${entry.country ? '('+entry.country+')' : ''}` : '-'}
                                    </td>
                                    <td className="p-3 text-right font-bold tenant-text tabular-nums">{formatAmount(entry.liters)} L</td>
                                    <td className="p-3 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                        {formatAmount(entry.total_cost)}{' '}
                                        <span className="text-xs font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                                            {normalizeCurrency(entry.currency)}
                                        </span>
                                    </td>
                                    <td className="p-3 text-center">
                                        {entry.receipt_photo_url ? (
                                            <a href={entry.receipt_photo_url} target="_blank" rel="noreferrer" aria-label="Vezi bonul alimentar" className="inline-flex min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] items-center justify-center p-1.5 bg-black/[0.04] dark:bg-white/[0.06] tenant-text rounded-2xl hover:bg-black/[0.08] dark:hover:bg-white/[0.12] transition-colors" title="Vezi Bon">
                                                <FileText className="w-4 h-4" aria-hidden="true" />
                                            </a>
                                        ) : <span className="text-slate-400 dark:text-slate-600">-</span>}
                                    </td>
                                    <td className="p-3 text-right">
                                        <button type="button" onClick={() => handleDelete(entry.id)} aria-label="Șterge alimentarea" className="inline-flex min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] items-center justify-center p-1.5 text-slate-500 hover:text-red-500 rounded-2xl hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors">
                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                        {filteredEntries.length > 0 && (
                            <tfoot className="bg-[var(--ui-surface-subtle)] dark:bg-white/[0.03] border-t border-[var(--ui-separator)]">
                                <tr data-testid="fuel-table-totals-row">
                                    <td colSpan="4" className="p-3 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                        Total ({filteredEntries.length} {filteredEntries.length === 1 ? 'alimentare' : 'alimentări'})
                                    </td>
                                    <td className="p-3 text-right font-bold tenant-text tabular-nums">
                                        {formatAmount(filteredTotalLiters)} L
                                    </td>
                                    <td className="p-3 text-right" colSpan="3">
                                        <div className="flex flex-wrap justify-end gap-2">
                                            {filteredCostByCurrency.map(([curr, amt]) => (
                                                <span
                                                    key={curr}
                                                    className="inline-flex items-baseline gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/60 text-xs font-bold text-emerald-700 dark:text-emerald-300 tabular-nums"
                                                >
                                                    <span>{formatAmount(amt)}</span>
                                                    <span>{curr}</span>
                                                </span>
                                            ))}
                                        </div>
                                    </td>
                                </tr>
                            </tfoot>
                        )}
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

export default VehicleFuelTab;
