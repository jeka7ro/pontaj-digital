import React, { useState, useEffect } from 'react';
import Autocomplete from 'react-google-autocomplete';
import { Plus, Trash2, FileText, Search, ChevronLeft, ChevronRight, Paperclip, X } from 'lucide-react';
import { formatAmount, groupCostsByCurrency, normalizeCurrency } from './currencyUtils';
import SearchableSelect from '../SearchableSelect';

const VehicleFuelTab = ({ vehicleId, sites = [], t }) => {
    const [entries, setEntries] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);

    // Pagination & Search
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(10);

    const [form, setForm] = useState({
        date: new Date().toISOString().split('T')[0],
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
            const adminStorage = localStorage.getItem('admin-storage');
            const token = adminStorage ? JSON.parse(adminStorage).state?.token : null;
            const res = await fetch(`/api/admin/fleet/fuel/${vehicleId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                alert(errData.detail || "Eroare la încărcarea alimentărilor.");
                return;
            }
            const data = await res.json();
            setEntries(data);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        try {
            const adminStorage = localStorage.getItem('admin-storage');
            const token = adminStorage ? JSON.parse(adminStorage).state?.token : null;
            const res = await fetch(`/api/admin/fleet/fuel`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    ...form,
                    vehicle_id: vehicleId,
                    liters: parseFloat(form.liters),
                    total_cost: parseFloat(form.total_cost),
                    currency: normalizeCurrency(form.currency),
                    site_id: form.site_id || null
                })
            });

            if (res.ok) {
                const entry = await res.json();
                if (receiptFile) {
                    const formData = new FormData();
                    formData.append('file', receiptFile);
                    const uploadRes = await fetch(`/api/admin/fleet/fuel/${entry.id}/upload-receipt`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}` },
                        body: formData
                    });
                    if (!uploadRes.ok) {
                        alert("Alimentarea a fost salvată, dar încărcarea bonului a eșuat.");
                    }
                }
                setShowForm(false);
                setForm({
                    date: new Date().toISOString().split('T')[0],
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
            } else {
                const errData = await res.json().catch(() => ({}));
                alert(errData.detail || "Eroare la salvare. Verificați datele introduse.");
            }
        } catch (error) {
            console.error("Error saving fuel entry", error);
        }
    };

    const handleDelete = async (id) => {
        if (!confirm("Sigur vrei să ștergi această alimentare?")) return;
        try {
            const adminStorage = localStorage.getItem('admin-storage');
            const token = adminStorage ? JSON.parse(adminStorage).state?.token : null;
            await fetch(`/api/admin/fleet/fuel/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            fetchEntries();
        } catch (error) {
            console.error("Error deleting", error);
        }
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
                    <div className="glass-input p-4 rounded-2xl flex items-center justify-between border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 min-w-0">
                        <div className="min-w-0">
                            <p className="text-xs text-slate-600 dark:text-slate-400 font-semibold mb-1">Total Litri (Luna crt.)</p>
                            <p className="text-lg font-bold text-slate-800 dark:text-slate-100 tabular-nums">{formatAmount(totalLiters)} L</p>
                        </div>
                    </div>
                    <div className="glass-input p-4 rounded-2xl flex items-center justify-between border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 min-w-0">
                        <div className="min-w-0 w-full">
                            <p className="text-xs text-slate-600 dark:text-slate-400 font-semibold mb-1">Total Cost (Luna crt.)</p>
                            {currentMonthCostByCurrency.length > 0 ? (
                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5" data-testid="fuel-monthly-costs-by-currency">
                                    {currentMonthCostByCurrency.map(([curr, amt]) => (
                                        <span key={curr} className="inline-flex items-baseline gap-1 text-lg font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                            <span>{formatAmount(amt)}</span>
                                            <span className="text-xs font-bold uppercase text-blue-600 dark:text-blue-400">{curr}</span>
                                        </span>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-lg font-bold text-slate-500 dark:text-slate-400 tabular-nums">0,00</p>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center justify-end">
                        <button type="button" onClick={() => setShowForm(true)} className="flex items-center justify-center gap-2 bg-blue-600 text-white px-5 h-11 md:h-10 w-full md:w-auto rounded-2xl font-semibold hover:bg-blue-700 transition-colors shadow-sm">
                            <Plus className="w-4 h-4" aria-hidden="true" /> Adaugă alimentare
                        </button>
                    </div>
                </div>
            )}

            {showForm && (
                <form onSubmit={handleSave} className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 rounded-2xl space-y-4 shadow-sm">
                    <h3 className="font-bold text-slate-800 dark:text-slate-100">Adaugă alimentare nouă</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                        <div>
                            <label htmlFor="fuel-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Data</label>
                            <input id="fuel-date" type="date" required value={form.date} onChange={e => setForm({...form, date: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400" />
                        </div>
                        <div>
                            <label htmlFor="fuel-time" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Ora</label>
                            <input id="fuel-time" type="time" value={form.time} onChange={e => setForm({...form, time: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400" />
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
                            <input id="fuel-card" type="text" value={form.fuel_card} onChange={e => setForm({...form, fuel_card: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400" placeholder="1234 5678..." />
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
                                className="glass-input w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
                            />
                        </div>
                        <div>
                            <label htmlFor="fuel-liters" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Litri</label>
                            <input id="fuel-liters" type="number" step="0.01" inputMode="decimal" required value={form.liters} onChange={e => setForm({...form, liters: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 tabular-nums" />
                        </div>
                        <div>
                            <label htmlFor="fuel-total-cost" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Total Cost</label>
                            <div className="flex gap-2">
                                <input id="fuel-total-cost" type="number" step="0.01" inputMode="decimal" required value={form.total_cost} onChange={e => setForm({...form, total_cost: e.target.value})} className="glass-input flex-1 min-w-0 px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 tabular-nums" placeholder="Ex: 50.5" />
                                <select aria-label="Monedă" value={form.currency} onChange={e => setForm({...form, currency: e.target.value})} className="glass-input w-24 shrink-0 px-3 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400">
                                    <option value="EUR">EUR</option>
                                    <option value="RON">RON</option>
                                    <option value="HUF">HUF</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    <div>
                        <label htmlFor="fuel-site" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Șantier (Opțional)</label>
                        <SearchableSelect
                            id="fuel-site"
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
                        <textarea id="fuel-notes" rows="2" value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} className="glass-input w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"></textarea>
                    </div>

                    <div>
                        <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Poză Bon</span>
                        <label className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:bg-blue-50/50 dark:hover:bg-slate-800 rounded-2xl cursor-pointer transition-colors text-sm text-slate-600 dark:text-slate-300 w-full">
                            <Paperclip className="w-4 h-4 text-blue-500 shrink-0" aria-hidden="true" />
                            <span className="truncate flex-1">{receiptFile ? receiptFile.name : 'Atașează document/poză...'}</span>
                            <input type="file" accept="image/*,.pdf" onChange={e => setReceiptFile(e.target.files[0])} className="hidden" />
                        </label>
                    </div>

                    <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700 mt-4">
                        <button type="button" onClick={() => setShowForm(false)} className="px-5 h-10 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-100 rounded-2xl text-sm font-bold transition-colors">Anulează</button>
                        <button type="submit" className="px-5 h-10 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-sm font-bold shadow-sm shadow-blue-600/20 transition-all flex items-center gap-2">Salvează</button>
                    </div>
                </form>
            )}

            {/* SEARCH BAR */}
            <div className="relative mb-3">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 z-[1]" aria-hidden="true" />
                <input
                    className="glass-input border border-slate-200 dark:border-slate-700 w-full outline-none focus:border-blue-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-full pl-9 pr-24 py-2 text-sm"
                    placeholder="Caută alimentare..."
                    aria-label="Caută alimentare"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                />
                {search && (
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 bg-blue-600 text-white rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        <span className="tabular-nums">{filteredEntries.length} / {entries.length}</span>
                        <button
                            type="button"
                            onClick={() => setSearch('')}
                            aria-label="Șterge căutarea"
                            className="p-0.5 hover:bg-blue-700 rounded-full transition-colors"
                        >
                            <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                    </div>
                )}
            </div>

            <div tabIndex={0} role="region" aria-label="Tabel alimentări vehicul" className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-t-xl bg-white dark:bg-slate-900 focus:outline-none">
                <table className="apple-table w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-slate-50/90 dark:bg-slate-900/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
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
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {loading && entries.length === 0 ? (
                            <tr><td colSpan="8" className="p-8 text-center text-slate-500 dark:text-slate-400">Se încarcă datele...</td></tr>
                        ) : paginatedEntries.length === 0 ? (
                            <tr><td colSpan="8" className="p-8 text-center text-slate-500 dark:text-slate-400">Nicio alimentare găsită.</td></tr>
                        ) : paginatedEntries.map((entry, index) => (
                            <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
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
                        <tfoot className="bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700">
                            <tr data-testid="fuel-table-totals-row">
                                <td colSpan="4" className="p-3 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                                    Total ({filteredEntries.length} {filteredEntries.length === 1 ? 'alimentare' : 'alimentări'})
                                </td>
                                <td className="p-3 text-right font-bold text-blue-700 dark:text-blue-400 tabular-nums">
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
            <div className="px-4 py-3 border-t border-x border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/40 rounded-b-xl">
                <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-300">
                    <span className="whitespace-nowrap flex items-center gap-2">
                        Afișează
                        <select value={rowsPerPage} onChange={e => setRowsPerPage(Number(e.target.value))} aria-label="Rânduri pe pagină" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-full px-3 py-1 outline-none focus:border-blue-400">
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
                    <button type="button" aria-label="Pagina anterioară" className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center p-1 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors text-slate-600 dark:text-slate-300" onClick={() => setPage(p => p - 1)} disabled={page === 1}><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
                    <button type="button" aria-label="Pagina următoare" className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center p-1 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 transition-colors text-slate-600 dark:text-slate-300" onClick={() => setPage(p => p + 1)} disabled={page === totalPages || totalPages === 0}><ChevronRight className="w-4 h-4" aria-hidden="true" /></button>
                </div>
            </div>
        </div>
    );
};

export default VehicleFuelTab;
