import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Search, CheckCircle2, AlertCircle, Clock, Users, Building2, User } from 'lucide-react';
import api from '../../lib/api';
import { useUIStore } from '../../store/uiStore';
import SearchableSelect from '../../components/SearchableSelect';

export default function AlertsManagement() {
    const [alerts, setAlerts] = useState([]);
    const [sites, setSites] = useState([]);
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const { showToast } = useUIStore();

    const [isCreating, setIsCreating] = useState(false);
    const [formData, setFormData] = useState({
        message: '',
        target_type: 'ALL',
        target_id: ''
    });

    useEffect(() => {
        fetchData();
    }, []);

    const fetchData = async () => {
        try {
            setLoading(true);
            const [sitesRes, usersRes] = await Promise.all([
                api.get('/admin/sites/', { params: { page_size: 1000, status: 'active' } }),
                api.get('/admin/users/', { params: { page_size: 1000, is_active: true } })
            ]);
            setSites(Array.isArray(sitesRes.data?.sites) ? sitesRes.data.sites : (Array.isArray(sitesRes.data) ? sitesRes.data : []));
            setUsers(Array.isArray(usersRes.data?.users) ? usersRes.data.users : (Array.isArray(usersRes.data) ? usersRes.data : []));
            
            try {
                const alertsRes = await api.get('/alerts/all');
                setAlerts(Array.isArray(alertsRes.data) ? alertsRes.data : []);
            } catch (e) {
                setAlerts([]);
            }
        } catch (error) {
            console.error('Error fetching data', error);
            showToast('Eroare la încărcarea datelor', 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleDelete = async (alertId) => {
        try {
            await api.delete(`/alerts/${alertId}`);
            showToast('Mesaj șters!', 'success');
            fetchData();
        } catch (error) {
            console.error('Error deleting alert', error);
            showToast('Eroare la ștergerea mesajului', 'error');
        }
    };

    const handleCreate = async (e) => {
        e.preventDefault();
        try {
            const payload = {
                message: formData.message,
                target_type: formData.target_type,
                target_id: formData.target_id || null
            };
            
            await api.post('/alerts/', payload);
            showToast('Mesaj trimis cu succes!', 'success');
            setIsCreating(false);
            setFormData({ message: '', target_type: 'ALL', target_id: '' });
            fetchData(); // Refresh list
        } catch (error) {
            console.error('Error creating alert', error);
            showToast('Eroare la trimiterea mesajului', 'error');
        }
    };

    return (
        <div className="p-6 max-w-6xl mx-auto">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Avizier Digital (Alerte)</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">Trimite mesaje și alerte instantanee către muncitori</p>
                </div>
                <button
                    onClick={() => setIsCreating(true)}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-2xl font-medium flex items-center gap-2"
                >
                    <Plus className="w-5 h-5" />
                    Mesaj Nou
                </button>
            </div>

            {isCreating && (
                <div className="ui-card p-6 rounded-2xl mb-8 animate-fade-in-up">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Compune Mesaj Nou</h2>
                    <form onSubmit={handleCreate} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Mesaj / Anunț</label>
                            <textarea
                                required
                                rows={3}
                                className="w-full p-3 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-2xl focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)] outline-none"
                                placeholder="Scrie aici mesajul care va apărea pe ecranul muncitorilor..."
                                value={formData.message}
                                onChange={e => setFormData({...formData, message: e.target.value})}
                            />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="alert-target-type" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Destinatar (Cine vede mesajul)</label>
                                <SearchableSelect
                                    id="alert-target-type"
                                    showEmptyOption={false}
                                    allowClear={false}
                                    value={formData.target_type}
                                    onChange={(val) => setFormData({...formData, target_type: val, target_id: ''})}
                                    searchPlaceholder="Caută destinatar..."
                                    options={[
                                        { value: 'ALL', label: 'Toată lumea (Global)' },
                                        { value: 'SITE', label: 'Un șantier specific' },
                                        { value: 'USER', label: 'Un muncitor specific' },
                                    ]}
                                />
                            </div>

                            {formData.target_type === 'SITE' && (
                                <div>
                                    <label htmlFor="alert-site-select" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Alege Șantierul</label>
                                    <SearchableSelect
                                        id="alert-site-select"
                                        hideSearch={false}
                                        required
                                        value={formData.target_id}
                                        onChange={(val) => setFormData({ ...formData, target_id: val })}
                                        placeholder="-- Selectează --"
                                        emptyLabel="-- Selectează --"
                                        searchPlaceholder="Caută șantier..."
                                        options={sites.map(s => ({ value: s.id, label: s.name }))}
                                    />
                                </div>
                            )}

                            {formData.target_type === 'USER' && (
                                <div>
                                    <label htmlFor="alert-user-select" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Alege Muncitorul</label>
                                    <SearchableSelect
                                        id="alert-user-select"
                                        hideSearch={false}
                                        required
                                        value={formData.target_id}
                                        onChange={(val) => setFormData({ ...formData, target_id: val })}
                                        placeholder="-- Selectează --"
                                        emptyLabel="-- Selectează --"
                                        searchPlaceholder="Caută muncitor..."
                                        options={users.map(u => ({ value: u.id, label: u.full_name, subLabel: u.employee_code }))}
                                    />
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setIsCreating(false)}
                                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-2xl font-medium"
                            >
                                Anulează
                            </button>
                            <button
                                type="submit"
                                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-2xl font-bold flex items-center gap-2"
                            >
                                <AlertCircle className="w-5 h-5" />
                                Trimite Mesajul
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <div className="ui-card rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-[var(--ui-separator)] bg-[var(--ui-surface-subtle)] flex justify-between items-center">
                    <h3 className="font-bold text-slate-800 dark:text-slate-100">Istoric Mesaje</h3>
                </div>
                
                {loading ? (
                    <div className="p-8 text-center text-slate-500 dark:text-slate-400">Se încarcă...</div>
                ) : alerts.length === 0 ? (
                    <div className="p-12 text-center">
                        <AlertCircle className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                        <p className="text-slate-500 dark:text-slate-400 font-medium">Nu există niciun mesaj trimis.</p>
                    </div>
                ) : (
                    <div className="divide-y divide-[var(--ui-separator)]">
                        {alerts.map(alert => (
                            <div key={alert.id} className="p-4 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors flex gap-4">
                                <div className="mt-1">
                                    <div className="bg-amber-100 dark:bg-amber-950/60 p-2 rounded-2xl text-amber-600 dark:text-amber-400">
                                        <AlertCircle className="w-6 h-6" />
                                    </div>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-slate-900 dark:text-slate-100 font-medium mb-1">{alert.message}</p>
                                    <div className="flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                                        <span className="flex items-center gap-1 tabular-nums">
                                            <Clock className="w-3.5 h-3.5" />
                                            {new Date(alert.created_at).toLocaleString('ro-RO')}
                                        </span>
                                        <span className="flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                                            {alert.target_type === 'ALL' && <><Users className="w-3.5 h-3.5 text-blue-500"/> Către toți</>}
                                            {alert.target_type === 'SITE' && <><Building2 className="w-3.5 h-3.5 text-indigo-500"/> Șantier Specific</>}
                                            {alert.target_type === 'USER' && <><User className="w-3.5 h-3.5 text-emerald-500"/> Muncitor Specific</>}
                                        </span>
                                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full font-bold tabular-nums">
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            {alert.acknowledgements_count || 0} Confirmări
                                        </span>
                                    </div>
                                </div>
                                <div>
                                    <button onClick={() => handleDelete(alert.id)} className="text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50 p-2 rounded-2xl transition-colors" title="Șterge">
                                        <Trash2 className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
