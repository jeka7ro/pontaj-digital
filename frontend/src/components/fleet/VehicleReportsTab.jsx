import React, { useState, useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatAmount, formatCurrencyMapText, sortCurrencyEntries } from './currencyUtils';
import SearchableSelect from '../SearchableSelect';
import api from '../../lib/api';

const VehicleReportsTab = ({ vehicleId, sites = [], t }) => {
    const [loading, setLoading] = useState(false);
    const [reports, setReports] = useState([]);

    const [filters, setFilters] = useState({
        month: new Date().toISOString().substring(0, 7), // YYYY-MM
        site_id: '',
        supplier: 'Toate'
    });

    const fetchReport = async () => {
        setLoading(true);
        try {
            const res = await api.post('/admin/fleet/reports', {
                month: filters.month,
                vehicle_id: vehicleId,
                site_id: filters.site_id || null,
                supplier: filters.supplier
            });
            setReports(Array.isArray(res.data) ? res.data : []);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (vehicleId) fetchReport();
    }, [vehicleId, filters]);

    const getReportCostText = (r) => {
        const entries = sortCurrencyEntries(r.costs_by_currency);
        if (entries.length > 0) return formatCurrencyMapText(entries);
        return `${formatAmount(r.total_cost)}`;
    };

    const getReportCostPerKmText = (r) => {
        const entries = sortCurrencyEntries(r.cost_per_km_by_currency);
        if (entries.length > 0) return formatCurrencyMapText(entries, '/km');
        return `${formatAmount(r.cost_per_km)} / km`;
    };

    const getSupplierCostText = (r, sup, fallbackCost) => {
        const currMap = r.supplier_costs_by_currency?.[sup];
        const entries = sortCurrencyEntries(currMap);
        if (entries.length > 0) return formatCurrencyMapText(entries);
        return formatAmount(fallbackCost);
    };

    const handleExportExcel = () => {
        if (reports.length === 0) return;
        const r = reports[0];

        const data = [
            ["Raport Lunar Parc Auto"],
            ["Mașină", `${r.vehicle_name} (${r.plate_number})`],
            ["Șantier Principal", r.site_name || "N/A"],
            [""],
            ["Sumar"],
            ["Km parcurși", `${r.km_driven} km`],
            ["Alimentări (număr)", r.total_fuel_entries],
            ["Total litri", `${r.total_liters} L`],
            ["Cost Combustibil", getReportCostText(r)],
            ["Consum Mediu", `${r.avg_consumption} L/100km`],
            ["Cost per km", getReportCostPerKmText(r)],
            [""],
            ["Costuri pe Furnizori"]
        ];

        Object.entries(r.supplier_costs || {}).forEach(([sup, cost]) => {
            data.push([sup, getSupplierCostText(r, sup, cost)]);
        });

        const ws = XLSX.utils.aoa_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Raport");
        XLSX.writeFile(wb, `Raport_${r.plate_number}_${filters.month}.xlsx`);
    };

    const handleExportPDF = () => {
        window.print();
    };

    return (
        <div className="space-y-4">
            <div className="ui-inset-card p-4 rounded-2xl print:hidden">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                    <div>
                        <label htmlFor="report-month" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Lună</label>
                        <input id="report-month" type="month" value={filters.month} onChange={e => setFilters({...filters, month: e.target.value})} className="glass-input w-full px-3 py-2 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)]" />
                    </div>
                    <div>
                        <label htmlFor="report-site" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Șantier (Opțional)</label>
                        <SearchableSelect
                            id="report-site"
                            hideSearch={false}
                            value={filters.site_id}
                            onChange={(val) => setFilters({ ...filters, site_id: val })}
                            placeholder="-- Toate Șantierele --"
                            emptyLabel="-- Toate Șantierele --"
                            searchPlaceholder="Caută șantier..."
                            options={sites.map(s => ({ value: s.id, label: s.name }))}
                        />
                    </div>
                    <div>
                        <label htmlFor="report-supplier" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Furnizor</label>
                        <SearchableSelect
                            id="report-supplier"
                            showEmptyOption={false}
                            allowClear={false}
                            value={filters.supplier}
                            onChange={(val) => setFilters({ ...filters, supplier: val })}
                            placeholder="Toate"
                            searchPlaceholder="Caută furnizor..."
                            options={['Toate', 'DKV', 'OMV', 'Petrom', 'Rompetrol', 'Lukoil'].map(s => ({ value: s, label: s }))}
                        />
                    </div>
                    <div className="flex gap-2">
                        <button type="button" onClick={handleExportPDF} disabled={reports.length === 0} className="ui-btn-secondary flex-1 h-10 disabled:opacity-50">
                            PDF
                        </button>
                        <button type="button" onClick={handleExportExcel} disabled={reports.length === 0} className="ui-btn-secondary flex-1 h-10 disabled:opacity-50">
                            Excel
                        </button>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="p-8 text-center text-slate-500 dark:text-slate-400">Generare raport...</div>
            ) : reports.length === 0 ? (
                <div className="p-8 text-center text-slate-500 dark:text-slate-400 flex flex-col items-center">
                    <AlertCircle className="w-8 h-8 mb-2 opacity-50" aria-hidden="true" />
                    <p>Nicio dată găsită pentru filtrele selectate.</p>
                </div>
            ) : (
                <div className="ui-card p-6 rounded-2xl print:shadow-none print:border-none print:p-0" id="report-content">
                    {reports.map((r, idx) => {
                        const costEntries = sortCurrencyEntries(r.costs_by_currency);
                        const costPerKmEntries = sortCurrencyEntries(r.cost_per_km_by_currency);

                        return (
                            <div key={idx} className="space-y-6">
                                <div className="border-b border-slate-200 dark:border-slate-700 pb-4">
                                    <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100">{r.vehicle_name} — {filters.month}</h2>
                                    <p className="text-slate-500 dark:text-slate-400 tabular-nums">{r.plate_number}</p>
                                </div>

                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Șantier Principal</p>
                                        <p className="font-semibold text-slate-800 dark:text-slate-100">{r.site_name || '-'}</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Km parcurși</p>
                                        <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{formatAmount(r.km_driven)} km</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Alimentări</p>
                                        <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{r.total_fuel_entries}</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Total litri</p>
                                        <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{formatAmount(r.total_liters)} L</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Cost combustibil</p>
                                        {costEntries.length > 0 ? (
                                            <div className="flex flex-wrap gap-x-3 gap-y-1 font-semibold text-red-600 dark:text-red-400 tabular-nums">
                                                {costEntries.map(([curr, amt]) => (
                                                    <span key={curr}>{formatAmount(amt)} {curr}</span>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="font-semibold text-red-600 dark:text-red-400 tabular-nums">{formatAmount(r.total_cost)}</p>
                                        )}
                                    </div>
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Consum mediu</p>
                                        <p className="font-semibold tenant-text tabular-nums">{formatAmount(r.avg_consumption)} L/100 km</p>
                                    </div>
                                    <div>
                                        <p className="text-slate-500 dark:text-slate-400">Cost / km</p>
                                        {costPerKmEntries.length > 0 ? (
                                            <div className="flex flex-wrap gap-x-3 gap-y-1 font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                                                {costPerKmEntries.map(([curr, amt]) => (
                                                    <span key={curr}>{formatAmount(amt)} {curr}/km</span>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{formatAmount(r.cost_per_km)}</p>
                                        )}
                                    </div>
                                </div>

                                {Object.keys(r.supplier_costs || {}).length > 0 && (
                                    <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-700">
                                        <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-3">Defalcare Furnizori</h3>
                                        <div className="space-y-2">
                                            {Object.entries(r.supplier_costs).map(([sup, cost]) => {
                                                const supCurrEntries = sortCurrencyEntries(r.supplier_costs_by_currency?.[sup]);
                                                return (
                                                    <div key={sup} className="ui-inset-card flex justify-between items-center gap-3 p-2.5 rounded-2xl">
                                                        <span className="font-semibold text-slate-600 dark:text-slate-300">{sup}</span>
                                                        <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums text-right">
                                                            {supCurrEntries.length > 0
                                                                ? formatCurrencyMapText(supCurrEntries)
                                                                : formatAmount(cost)}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default VehicleReportsTab;
