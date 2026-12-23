import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import api from '../../lib/api'
import DataTable from '../../components/DataTable'
import { Loader2, X, Plus, Edit2, Trash2, Building2, Users, CalendarClock, UploadCloud, FileText, Check as CheckIcon, BarChart2, Download, Paperclip, ExternalLink, Search, Car, Save, ChevronLeft, ChevronRight, ChevronDown, Sparkles } from 'lucide-react'
import VehicleFuelTab from '../../components/fleet/VehicleFuelTab'
import VehicleKmTab from '../../components/fleet/VehicleKmTab'
import VehicleReportsTab from '../../components/fleet/VehicleReportsTab'
import * as XLSX from 'xlsx'
import AdminVehicleCleaning from './AdminVehicleCleaning'
import SearchableSelect from '../../components/SearchableSelect'
import { useUIStore } from '../../store/uiStore'
import { getTodayBerlin, getMonthStartBerlin } from '../../lib/date'
import { isPdfUrl } from '../../lib/media'

const VEHICLE_TYPES = ['car', 'van', 'truck', 'excavator', 'grader', 'compactor', 'pile_driver', 'concrete_mixer', 'tractor_trailer', 'forklift', 'telehandler', 'cherry_picker', 'crane_truck', 'crane', 'pickup_4x4', 'mobile_workshop', 'generator', 'other']
const VEHICLE_STATUSES = ['active', 'service', 'inactive']

const STATUS_COLORS = {
    active: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800',
    service: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800',
    inactive: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-700 dark:text-slate-400 dark:border-slate-600',
}

const MultiSelectDropdown = ({ options, selectedIds, onChange, placeholder, searchPlaceholder, displayFn }) => {
    const [isOpen, setIsOpen] = useState(false)
    const [search, setSearch] = useState('')
    const wrapperRef = useRef(null)

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setIsOpen(false)
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const filtered = options.filter(o => displayFn(o).toLowerCase().includes(search.toLowerCase()))
    const allChecked = filtered.length > 0 && filtered.every(o => selectedIds.includes(o.id))

    return (
        <div ref={wrapperRef} className="relative w-full sm:w-64">
            <button type="button" onClick={() => setIsOpen(!isOpen)} className="w-full px-4 h-10 text-sm rounded-full border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-blue-500 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none transition-all shadow-sm flex items-center justify-between">
                <span className="truncate">{selectedIds.length > 0 ? `${selectedIds.length} șantiere selectate` : placeholder}</span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            
            {isOpen && (
                <div className="absolute z-50 mt-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl overflow-hidden flex flex-col">
                    <div className="p-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
                        <div className="relative">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                            <input 
                                type="text" autoFocus 
                                value={search} onChange={e => setSearch(e.target.value)} 
                                placeholder={searchPlaceholder}
                                className="w-full h-8 pl-8 pr-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full outline-none focus:ring-2 focus:ring-blue-500"
                            />
                        </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto p-1 custom-scrollbar">
                        <label className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl cursor-pointer text-sm font-semibold border-b border-slate-100 dark:border-slate-800 mb-1">
                            <input type="checkbox" checked={allChecked} onChange={() => {
                                if (allChecked) onChange(selectedIds.filter(id => !filtered.find(o => o.id === id)))
                                else onChange([...new Set([...selectedIds, ...filtered.map(o => o.id)])])
                            }} className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                            Selectează Toate
                        </label>
                        {filtered.length === 0 ? (
                            <div className="px-3 py-4 text-center text-xs text-slate-400">Nu s-au găsit rezultate.</div>
                        ) : filtered.map(o => (
                            <label key={o.id} className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl cursor-pointer text-sm transition-colors text-slate-700 dark:text-slate-300">
                                <input type="checkbox" checked={selectedIds.includes(o.id)} onChange={(e) => {
                                    if (e.target.checked) onChange([...selectedIds, o.id])
                                    else onChange(selectedIds.filter(id => id !== o.id))
                                }} className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                                {displayFn(o)}
                            </label>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}

export default function FleetManagement() {
    const navigate = useNavigate()
    const { t } = useTranslation()
    const { showToast, showDialog } = useUIStore()
    const [vehicles, setVehicles] = useState([])
    const [sites, setSites] = useState([])
    const [users, setUsers] = useState([])
    const [categories, setCategories] = useState([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [success, setSuccess] = useState(null)


    // Modal state
    const [showModal, setShowModal] = useState(false)
    const [editingVehicle, setEditingVehicle] = useState(null)
    const [activeTab, setActiveTab] = useState('info') // 'info' | 'sites' | 'drivers'
    const [saving, setSaving] = useState(false)

    // Form state
    const [form, setForm] = useState({
        name: '', plate_number: '', chassis_number: '', type: 'van', year: new Date().getFullYear(), status: 'active', notes: ''
    })
    const [selectedSiteIds, setSelectedSiteIds] = useState([])
    const [selectedUserIds, setSelectedUserIds] = useState([])
    const [siteSearch, setSiteSearch] = useState('')
    const [userSearch, setUserSearch] = useState('')
    const [mainTab, setMainTab] = useState('cars') // 'cars' | 'equipment' | 'cleaning' | 'report' | 'categories'
    const CAR_TYPES = ['car', 'van', 'pickup_4x4', 'truck'] // Fallback legacy types
    const [showLogModal, setShowLogModal] = useState(false)
    const [logEquipment, setLogEquipment] = useState(null)
    const [logForm, setLogForm] = useState({ date: getTodayBerlin(), site_id: '', operator_id: '', is_used: true, refueled: false, refuel_liters: '', notes: '' })
    
    // Document upload modal
    const [showDocModal, setShowDocModal] = useState(false)
    const [editingDocId, setEditingDocId] = useState(null)
    const [docFile, setDocFile] = useState(null)
    const [docForm, setDocForm] = useState({ name: '', expiry_date: '' })
    const [uploadingDoc, setUploadingDoc] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [catSearchQuery, setCatSearchQuery] = useState('')
    const [filterSiteIds, setFilterSiteIds] = useState([])

    // Fleet report
    const [reportData, setReportData] = useState([])
    const [reportLoading, setReportLoading] = useState(false)
    const [reportDateFrom, setReportDateFrom] = useState(() => getMonthStartBerlin())
    const [reportDateTo, setReportDateTo] = useState(() => getTodayBerlin())

    // Categories
    const [showCatModal, setShowCatModal] = useState(false)
    const [editingCat, setEditingCat] = useState(null)
    const [catForm, setCatForm] = useState({ name: '', group: 'equipment', icon: 'tractor' })
    const [savingCat, setSavingCat] = useState(false)

    const fetchReport = useCallback(async () => {
        setReportLoading(true)
        try {
            const res = await api.get('/admin/vehicles/fleet-report', { params: { date_from: reportDateFrom, date_to: reportDateTo } })
            setReportData(res.data || [])
        } catch (e) {
            console.error(e)
        } finally {
            setReportLoading(false)
        }
    }, [reportDateFrom, reportDateTo])

    const filteredVehicles = vehicles.filter(v => {
        const cat = categories.find(c => c.name === v.type);
        const group = cat ? cat.group : (CAR_TYPES.includes(v.type) ? 'car' : 'equipment');
        return mainTab === 'cars' ? group === 'car' : group === 'equipment';
    }).filter(v => 
        !searchQuery || 
        v.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
        (v.plate_number && v.plate_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (v.chassis_number && v.chassis_number.toLowerCase().includes(searchQuery.toLowerCase()))
    ).filter(v => filterSiteIds.length === 0 || (v.site_ids && v.site_ids.some(id => filterSiteIds.includes(id))))

    const filteredSites = sites.filter(s => (s.name || '').toLowerCase().includes(siteSearch.toLowerCase()) || (s.county || '').toLowerCase().includes(siteSearch.toLowerCase()))
    
    // Filter users dynamically based on selected sites
    const validUserIds = new Set();
    if (selectedSiteIds.length > 0) {
        selectedSiteIds.forEach(siteId => {
            const site = sites.find(s => s.id === siteId);
            if (site && site.assigned_worker_ids) {
                site.assigned_worker_ids.forEach(id => validUserIds.add(id));
            }
        });
    }
    
    const filteredUsers = users.filter(u => {
        // Exclude super administrators only
        if (u.role_name?.toLowerCase().includes('super')) return false;

        // Must be in the valid user set if any sites are selected
        if (selectedSiteIds.length > 0 && !validUserIds.has(u.id)) return false;
        
        return `${u.first_name} ${u.last_name} ${u.employee_code}`.toLowerCase().includes(userSearch.toLowerCase());
    })

    const filteredCategories = categories.filter(c =>
        c.name.toLowerCase().includes(catSearchQuery.toLowerCase())
    )
    const [deleteTarget, setDeleteTarget] = useState(null)
    const [previewDoc, setPreviewDoc] = useState(null)

    const fetchAll = useCallback(async () => {
        setLoading(true)
        try {
            const [vRes, sRes, uRes, cRes] = await Promise.all([
                api.get('/admin/vehicles', { params: { page_size: 1000 } }),
                api.get('/admin/sites/', { params: { page_size: 1000 } }),
                api.get('/admin/users/', { params: { is_active: true, page_size: 1000 } }),
                api.get('/admin/fleet-categories')
            ])
            setVehicles(Array.isArray(vRes.data?.vehicles) ? vRes.data.vehicles : (Array.isArray(vRes.data) ? vRes.data : []))
            setSites(Array.isArray(sRes.data?.sites) ? sRes.data.sites : (Array.isArray(sRes.data) ? sRes.data : []))
            setUsers(Array.isArray(uRes.data?.users) ? uRes.data.users : (Array.isArray(uRes.data) ? uRes.data : []))
            setCategories(cRes.data || [])
            setError(null)
        } catch (e) {
            setError(t('fleet.errors.load'))
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { fetchAll() }, [fetchAll])

    useEffect(() => {
        if (mainTab === 'report') {
            fetchReport()
        }
    }, [mainTab, reportDateFrom, reportDateTo, fetchReport])

    const openAdd = () => {
        setEditingVehicle(null)
        setForm({ name: '', plate_number: '', chassis_number: '', type: mainTab === 'cars' ? 'van' : 'excavator', year: new Date().getFullYear(), status: 'active', notes: '' })
        setSelectedSiteIds([])
        setSelectedUserIds([])
        setActiveTab('info')
        setShowModal(true)
    }

    const openEdit = (v, initialTab = 'info') => {
        setEditingVehicle(v)
        setForm({ name: v.name, plate_number: v.plate_number || '', chassis_number: v.chassis_number || '', type: v.type || 'van', year: v.year || new Date().getFullYear(), status: v.status || 'active', notes: v.notes || '' })
        setSelectedSiteIds((v.site_ids || []))
        setSelectedUserIds((v.user_ids || []))
        setActiveTab(initialTab)
        setShowModal(true)
    }

    const handleSave = async () => {
        if (!form.name.trim()) return
        setSaving(true)
        try {
            const payload = { ...form, site_ids: selectedSiteIds, user_ids: selectedUserIds }
            if (editingVehicle) {
                await api.put(`/admin/vehicles/${editingVehicle.id}`, payload)
            } else {
                await api.post('/admin/vehicles', payload)
            }
            setShowModal(false)
            fetchAll()
        } catch (e) {
            showToast(e.response?.data?.detail || t('fleet.errors.save'), 'error')
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = async () => {
        if (!deleteTarget) return
        try {
            await api.delete(`/admin/vehicles/${deleteTarget.id}`)
            setDeleteTarget(null)
            fetchAll()
        } catch { showToast(t('fleet.errors.delete'), 'error') }
    }

    const handleSaveCat = async () => {
        if (!catForm.name.trim()) return
        setSavingCat(true)
        try {
            if (editingCat) {
                await api.put(`/admin/fleet-categories/${editingCat.id}`, catForm)
            } else {
                await api.post('/admin/fleet-categories', catForm)
            }
            setShowCatModal(false)
            setSuccess('Categorie salvată cu succes!')
            setTimeout(() => setSuccess(null), 3000)
            fetchAll()
        } catch (e) {
            setError(e.response?.data?.detail || 'Eroare salvare categorie')
        } finally {
            setSavingCat(false)
        }
    }

    const handleDeleteCat = (id) => {
        showDialog({
            title: 'Ștergere categorie',
            message: 'Sigur vrei să ștergi această categorie? Utilajele existente își vor păstra numele categoriei.',
            type: 'danger',
            confirmText: 'Șterge',
            onConfirm: async () => {
                try {
                    await api.delete(`/admin/fleet-categories/${id}`)
                    showToast('Categorie ștearsă cu succes!', 'success')
                    fetchAll()
                } catch (e) {
                    setError(e.response?.data?.detail || 'Eroare ștergere categorie')
                }
            }
        })
    }

    const toggleId = (id, list, setList) => {
        setList(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
    }

    const exportTableToExcel = () => {
        let headers = [];
        let rows = [];
        
        if (mainTab === 'cars' || mainTab === 'equipment') {
            headers = ['Nume', 'Nr. Inmatriculare / Serie', 'Tip', 'KM', 'Combustibil L', 'Santiere Alocate', 'Soferi Alocati'];
            rows = filteredVehicles.map(v => {
                const sList = (v.site_ids || []).map(id => sites.find(s => s.id === id)?.name).filter(Boolean).join('; ');
                const uList = (v.user_ids || []).map(id => {
                    const u = users.find(x => x.id === id);
                    return u ? `${u.first_name} ${u.last_name}` : null;
                }).filter(Boolean).join('; ');
                return [
                    v.name,
                    v.plate_number || v.chassis_number || '',
                    v.type,
                    v.total_km || 0,
                    v.total_fuel || 0,
                    sList || '-',
                    uList || '-'
                ];
            });
        } else if (mainTab === 'report') {
            headers = ['Vehicul / Utilaj', 'Nr. Inmatriculare', 'Tip', 'Zile Lucrate', 'Zile Inactive', 'Motorina (L)', 'Alimentari', 'Ultimul Operator'];
            rows = reportData.map(r => [
                r.vehicle_name,
                r.registration || '',
                r.type || '',
                r.days_used || 0,
                r.days_idle || 0,
                r.total_fuel_liters || 0,
                r.refuel_events || 0,
                r.last_operator || ''
            ]);
        } else {
            return;
        }

        const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Sheet1");
        XLSX.writeFile(workbook, `export_${mainTab}_${getTodayBerlin()}.xlsx`);
    };


    const handleSaveLog = async () => {
        try {
            await api.post(`/admin/vehicles/equipment-logs`, {
                vehicle_id: logEquipment.id,
                site_id: logForm.site_id || null,
                operator_id: logForm.operator_id || null,
                date: logForm.date,
                is_used: logForm.is_used,
                refueled: logForm.refueled,
                refuel_liters: logForm.refueled ? parseFloat(logForm.refuel_liters || 0) : 0,
                notes: logForm.notes
            })
            setShowLogModal(false)
            setLogEquipment(null)
            fetchAll()
        } catch (e) {
            setError('Eroare salvare pontaj utilaj: ' + (e.response?.data?.detail || e.message))
        }
    }

    const handleUploadDoc = async () => {
        if (!docFile || !editingVehicle) return
        setUploadingDoc(true)
        const fd = new FormData()
        fd.append('file', docFile)
        if (docForm.name) fd.append('custom_name', docForm.name)
        if (docForm.expiry_date) fd.append('expiry_date', docForm.expiry_date)

        try {
            const res = await api.post(`/admin/vehicles/${editingVehicle.id}/upload-document`, fd, { headers: { 'Content-Type': 'multipart/form-data'} })
            setEditingVehicle(res.data)
            fetchAll()
            setShowDocModal(false)
            setDocFile(null)
            setDocForm({ name: '', expiry_date: '' })
            setSuccess('Document încărcat cu succes!')
            setTimeout(() => setSuccess(null), 3500)
        } catch (err) {
            setError('Eroare incarcare document: ' + (err.response?.data?.detail || err.message))
        } finally {
            setUploadingDoc(false)
        }
    }

    const handleSaveDocEdit = async () => {
        if (!editingVehicle || !editingDocId) return;
        setUploadingDoc(true);
        try {
            const updatedDocs = editingVehicle.documents.map(d => {
                if (d.id === editingDocId) {
                    return { ...d, name: docForm.name, expiry_date: docForm.expiry_date || null };
                }
                return d;
            });
            const res = await api.put(`/admin/vehicles/${editingVehicle.id}`, { documents: updatedDocs });
            setEditingVehicle(res.data);
            fetchAll();
            setShowDocModal(false);
            setEditingDocId(null);
            setDocForm({ name: '', expiry_date: '' });
            setSuccess('Document actualizat cu succes!');
            setTimeout(() => setSuccess(null), 3000);
        } catch (e) {
            setError('Eroare actualizare document: ' + (typeof e.response?.data?.detail === 'string' ? e.response.data.detail : 'Date invalide'));
        } finally {
            setUploadingDoc(false);
        }
    };

    const handleDeleteDoc = (docId) => {
        showDialog({
            title: 'Ștergere document',
            message: 'Sigur vrei să ștergi acest document? Această acțiune este ireversibilă.',
            type: 'danger',
            confirmText: 'Șterge',
            onConfirm: async () => {
                try {
                    const updatedDocs = editingVehicle.documents.filter(d => d.id !== docId);
                    const res = await api.put(`/admin/vehicles/${editingVehicle.id}`, { documents: updatedDocs });
                    setEditingVehicle(res.data);
                    fetchAll();
                    showToast('Document șters cu succes!', 'success');
                } catch (e) {
                    setError('Eroare ștergere document: ' + (typeof e.response?.data?.detail === 'string' ? e.response.data.detail : 'Date invalide'));
                }
            }
        });
    };

    const columns = [
        {
            key: 'name', label: t('common.name'), sortable: true,
            render: (v) => (
                <div 
                    onClick={() => openEdit(v)}
                    className="cursor-pointer group"
                >
                    <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{v.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 w-full max-w-[220px]">
                        {v.plate_number && <span className="text-sm font-normal text-slate-700 dark:text-slate-300 shrink-0 group-hover:text-blue-500/80 transition-colors">{v.plate_number}</span>}
                        {v.chassis_number && <span className="text-sm font-normal text-slate-700 dark:text-slate-300 truncate flex-1 min-w-0 group-hover:text-blue-500/80 transition-colors" title={v.chassis_number}>SN: {v.chassis_number}</span>}
                    </div>
                </div>
            )
        },
        {
            key: 'type', label: t('fleet.type'), sortable: true,
            render: (v) => (
                <div className="flex flex-col gap-0.5 items-start">
                    <span className="text-sm font-normal text-slate-700 dark:text-slate-300">{t(`fleet.types.${v.type}`)}</span>
                    <span className="text-sm font-normal text-slate-700 dark:text-slate-300">An: {v.year || '—'}</span>
                </div>
            )
        },
        { 
            key: 'consum', label: 'KM / CONSUM',
            render: (v) => {
                const km = v.total_km || 0;
                const fuel = v.total_fuel || 0;
                return (
                    <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-normal text-slate-700 dark:text-slate-300">{km} km</span>
                        <span className="text-sm font-normal text-slate-700 dark:text-slate-300">{fuel} L</span>
                    </div>
                )
            }
        },
        {
            key: 'allocations', label: 'Alocare Șantier & Șofer',
            render: (v) => {
                const vehicleSites = (v.site_ids || []).map(id => sites.find(s => s.id === id)).filter(Boolean)
                const siteRender = vehicleSites.length === 0 
                    ? <span className="text-sm font-normal text-slate-400 dark:text-slate-500">—</span>
                    : (
                        <div className="flex flex-col gap-0">
                            <button onClick={(e) => { e.stopPropagation(); navigate('/admin/sites', { state: { openSiteId: vehicleSites[0].id } }); }} className="text-sm font-normal text-slate-700 dark:text-slate-300 hover:underline text-left truncate max-w-[150px]">{vehicleSites[0].name}</button>
                            {vehicleSites.length > 1 && <span className="text-sm font-normal text-slate-700 dark:text-slate-300">+{vehicleSites.length - 1} altele</span>}
                        </div>
                    );

                const count = v.user_ids?.length || 0
                const uList = (v.user_ids || []).map(id => users.find(u => u.id === id)).filter(Boolean)
                
                let driverRender = <span className="text-sm font-normal text-slate-400 dark:text-slate-500">—</span>;
                if (uList.length === 1) {
                    const u = uList[0]
                    driverRender = (
                        <div 
                            className="flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 p-0.5 -ml-0.5 rounded transition-colors w-fit mt-1"
                            onClick={(e) => { e.stopPropagation(); navigate(`/admin/employees/${u.id}`); }}
                        >
                            {u.avatar_path ? (
                                <img src={u.avatar_path.startsWith('http') ? u.avatar_path : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${u.avatar_path}`} alt="" className="w-5 h-5 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700" onError={e => { e.target.style.display = 'none' }} />
                            ) : (
                                <div className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-[9px] font-bold text-blue-600 dark:text-blue-400 ring-1 ring-blue-200 dark:ring-blue-800">
                                    {u.first_name?.charAt(0)}{u.last_name?.charAt(0)}
                                </div>
                            )}
                            <span className="text-sm font-normal text-slate-700 dark:text-slate-300 hover:text-blue-600 truncate max-w-[120px]">{`${u.first_name} ${u.last_name}`}</span>
                        </div>
                    )
                } else if (uList.length > 1) {
                    driverRender = (
                        <div className="flex items-center gap-1.5 mt-1">
                            <div className="flex -space-x-1.5">
                                {uList.slice(0, 3).map((u, i) => (
                                    u.avatar_path ? (
                                        <img key={i} src={u.avatar_path.startsWith('http') ? u.avatar_path : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${u.avatar_path}`} alt="" className="w-5 h-5 rounded-full object-cover ring-1 ring-white dark:ring-slate-900 relative" style={{ zIndex: 3 - i }} onError={e => { e.target.style.display = 'none' }} />
                                    ) : (
                                        <div key={i} className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-[9px] font-bold text-blue-600 dark:text-blue-400 ring-1 ring-white dark:ring-slate-900 relative" style={{ zIndex: 3 - i }}>
                                            {u.first_name?.charAt(0)}{u.last_name?.charAt(0)}
                                        </div>
                                    )
                                ))}
                            </div>
                            <span className="text-sm font-normal text-slate-700 dark:text-slate-300">({count})</span>
                        </div>
                    )
                }

                return (
                    <div className="flex flex-col gap-1.5">
                        {siteRender}
                        {driverRender}
                    </div>
                )
            }
        },
        {
            key: 'docs', label: 'Acte & Bonuri',
            render: (v) => {
                let docs = v.documents;
                if (typeof docs === 'string') {
                    try { docs = JSON.parse(docs); } catch (e) { docs = []; }
                }
                const docsCount = docs?.length || 0;
                const fuelReceiptsCount = v.fuel_receipts?.length || 0;
                
                if (docsCount === 0 && fuelReceiptsCount === 0) return <span className="text-sm font-normal text-slate-400 dark:text-slate-500">—</span>;
                
                let closestDoc = null;
                let daysLeft = null;
                const now = new Date();
                
                (docs || []).forEach(doc => {
                    if (doc.expiry_date) {
                        const exp = new Date(doc.expiry_date);
                        const diffTime = exp - now;
                        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                        
                        if (closestDoc === null || diffDays < daysLeft) {
                            closestDoc = doc;
                            daysLeft = diffDays;
                        }
                    }
                });

                let displayDoc = closestDoc || (docs && docs[0]);

                return (
                    <div className="flex flex-col gap-1.5">
                        {docsCount > 0 && (
                            <button 
                                onClick={(e) => { 
                                    e.stopPropagation(); 
                                    if (docsCount > 0) {
                                        setPreviewDoc({
                                            docs: docs,
                                            currentIndex: 0,
                                            isMultiple: true
                                        });
                                    }
                                }} 
                                className="flex items-center gap-1.5 p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg transition-colors text-left w-full max-w-[280px] -ml-1.5"
                                title={docsCount > 1 ? `Vezi toate cele ${docsCount} documente` : "Vezi documentul"}
                            >
                                <div className="text-slate-500 shrink-0">
                                    <Paperclip className="w-3.5 h-3.5" />
                                </div>
                                <span className="text-sm font-normal text-slate-700 dark:text-slate-300 truncate">
                                    {displayDoc.name || 'Document atașat'}
                                </span>
                                {displayDoc.expiry_date && daysLeft !== null && (
                                    <span className="text-sm font-normal text-slate-700 dark:text-slate-300 whitespace-nowrap ml-1">
                                        - {new Date(displayDoc.expiry_date).toLocaleDateString('ro-RO', {day: '2-digit', month: '2-digit', year: 'numeric'})} ({daysLeft < 0 ? 'Expirat' : `${daysLeft} zile`})
                                    </span>
                                )}
                                {docsCount > 1 && (
                                    <span className="text-sm font-normal text-slate-700 dark:text-slate-300 ml-auto shrink-0">
                                        +{docsCount - 1}
                                    </span>
                                )}
                            </button>
                        )}
                        
                        {fuelReceiptsCount > 0 && (
                            <button
                                onClick={(e) => { 
                                    e.stopPropagation(); 
                                    setPreviewDoc({
                                        docs: v.fuel_receipts,
                                        currentIndex: 0,
                                        isMultiple: true
                                    });
                                }}
                                className="flex items-center gap-1.5 p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg transition-colors text-left w-fit -ml-1.5 text-slate-700 dark:text-slate-300"
                                title={`${fuelReceiptsCount} Bonur${fuelReceiptsCount === 1 ? '' : 'i'} Combustibil`}
                            >
                                <div className="text-slate-500 shrink-0">
                                    <FileText className="w-3.5 h-3.5" />
                                </div>
                                <span className="text-sm font-normal text-slate-700 dark:text-slate-300">Bonuri</span>
                            </button>
                        )}
                    </div>
                )
            }
        },
        {
            key: '_actions', label: t('common.actions'),
            render: (v) => (
                <div 
                    className="flex items-center justify-end gap-1"
                    onClick={(e) => e.stopPropagation()}
                >
                    {!CAR_TYPES.includes(v.type) && (
                        <button onClick={() => { setLogEquipment(v); setShowLogModal(true); setLogForm({ date: getTodayBerlin(), site_id: v.site_ids?.[0] || '', operator_id: v.user_ids?.[0] || '', is_used: true, refueled: false, refuel_liters: '', notes: '' }) }} className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400" title="Pontaj Zilnic">
                            <CalendarClock className="w-4 h-4" />
                        </button>
                    )}
                    <button onClick={() => openEdit(v)} title={t('common.edit')} className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-400 hover:text-blue-600 dark:hover:text-blue-400">
                        <Edit2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => setDeleteTarget(v)} title={t('common.delete')} className="p-1.5 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-full transition-colors text-slate-400 hover:text-red-600 dark:hover:text-red-400">
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            )
        },
    ]

    const categoryColumns = [
        {
            key: 'name', label: 'NUME',
            render: (c) => (
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-2xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Car className="w-4 h-4" />
                    </div>
                    <span className="font-bold text-slate-900 dark:text-white">{c.name}</span>
                </div>
            )
        },
        {
            key: 'group', label: 'GRUP',
            render: (c) => (
                <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    {c.group === 'car' ? 'Mașină (Flotă)' : 'Utilaj / Echipament'}
                </span>
            )
        },
        {
            key: '_actions', label: t('common.actions'),
            render: (c) => (
                <div className="flex items-center justify-end gap-1">
                    <button onClick={() => { setEditingCat(c); setCatForm({ name: c.name, group: c.group, icon: c.icon || 'tractor' }); setShowCatModal(true); }} className="p-1.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        <Edit2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => handleDeleteCat(c.id)} className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors">
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            )
        }
    ]

    return (
        <div className="w-full">
            <div className="mb-5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{t('fleet.title')}</h1>
            </div>
            {/* Main Tabs */}
            <div className="flex items-center justify-end mb-5">
                <div className="flex bg-[var(--ui-surface-subtle)] p-1.5 rounded-full w-fit border border-[var(--ui-separator)] overflow-x-auto hide-scrollbar max-w-full">
                    <button
                        type="button"
                        onClick={() => setMainTab('cars')}
                        className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all shadow-sm flex items-center gap-2 whitespace-nowrap ${mainTab === 'cars' ? 'bg-[var(--ui-surface)] tenant-text' : 'bg-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 shadow-none'}`}
                    >
                        Parc Auto (Mașini)
                    </button>
                    <button
                        type="button"
                        onClick={() => setMainTab('equipment')}
                        className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all shadow-sm flex items-center gap-2 whitespace-nowrap ${mainTab === 'equipment' ? 'bg-[var(--ui-surface)] tenant-text' : 'bg-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 shadow-none'}`}
                    >
                        Utilaje
                    </button>
                    <button
                        onClick={() => { setMainTab('report'); fetchReport(); }}
                        className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all shadow-sm flex items-center gap-2 whitespace-nowrap ${mainTab === 'report' ? 'bg-white dark:bg-slate-700 text-violet-600 dark:text-violet-400' : 'bg-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 shadow-none'}`}
                    >
                        <BarChart2 className="w-4 h-4" />
                        Raport Consum
                    </button>
                    <button
                        onClick={() => setMainTab('categories')}
                        className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all shadow-sm flex items-center gap-2 whitespace-nowrap ${mainTab === 'categories' ? 'bg-white dark:bg-slate-700 text-pink-600 dark:text-pink-400' : 'bg-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 shadow-none'}`}
                    >
                        Categorii / Tipuri
                    </button>
                </div>
            </div>

            {error && (
                <div className="mb-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl text-red-700 dark:text-red-400 text-sm flex justify-between items-center">
                    <span>{error}</span>
                    <button onClick={() => setError(null)}><X className="w-4 h-4 opacity-70 hover:opacity-100" /></button>
                </div>
            )}

            {success && (
                <div className="mb-4 p-4 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-emerald-700 dark:text-emerald-400 text-sm flex justify-between items-center shadow-sm">
                    <span className="flex items-center gap-2"><CheckIcon className="w-5 h-5" /> {success}</span>
                    <button onClick={() => setSuccess(null)}><X className="w-4 h-4 opacity-70 hover:opacity-100" /></button>
                </div>
            )}

            {mainTab === 'categories' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden rounded-3xl">
                    <div className="p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900">
                        <div className="flex items-center gap-3 w-full sm:w-auto">
                            <div className="relative w-full sm:w-64">
                                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    placeholder="Caută categorie..."
                                    value={catSearchQuery}
                                    onChange={(e) => setCatSearchQuery(e.target.value)}
                                    className="w-full pl-9 pr-4 h-10 border border-slate-200 dark:border-slate-700 rounded-full text-sm outline-none focus:border-blue-400 dark:focus:border-blue-500 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white shadow-inner"
                                />
                            </div>
                        </div>

                        <button
                            onClick={() => { setEditingCat(null); setCatForm({ name: '', group: 'equipment', icon: 'tractor' }); setShowCatModal(true); }}
                            className="px-5 h-10 bg-blue-600 text-white rounded-full text-sm font-bold hover:bg-blue-700 hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-2 whitespace-nowrap"
                        >
                            <Plus className="w-4 h-4" />
                            Adaugă Categorie
                        </button>
                    </div>

                    <DataTable
                        columns={categoryColumns}
                        data={filteredCategories}
                        loading={loading}
                        defaultPageSize={25}
                        onRowClick={(row) => {
                            setEditingCat(row);
                            setCatForm({ name: row.name, group: row.group || 'equipment', icon: row.icon || 'tractor' });
                            setShowCatModal(true);
                        }}
                    />
                </div>
            )}

            {mainTab !== 'report' && mainTab !== 'categories' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden rounded-3xl">
                    <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700/50 bg-white dark:bg-slate-900">
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full lg:flex-1 min-w-0">
                            <MultiSelectDropdown 
                                options={sites}
                                selectedIds={filterSiteIds}
                                onChange={setFilterSiteIds}
                                placeholder="Toate Șantierele"
                                searchPlaceholder="Caută șantier..."
                                displayFn={s => s.name}
                            />
                            <div className="relative group flex items-center w-full sm:flex-1 sm:max-w-[260px] min-w-[160px]">
                                <div className="absolute left-3.5 text-slate-400 group-focus-within:text-blue-500 transition-colors">
                                    <Search className="w-4 h-4" />
                                </div>
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder={t('fleet.search_vehicle')}
                                    className="w-full h-10 pl-10 pr-[72px] bg-slate-50 dark:bg-slate-900 text-sm text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-full focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 outline-none transition-all"
                                />
                            {searchQuery && (
                                <div className="absolute right-1.5 flex items-center gap-1 bg-indigo-600 px-2 py-1 rounded-full shadow-sm">
                                    <span className="text-[10px] font-bold text-white">
                                        {filteredVehicles.length}/{vehicles.length}
                                    </span>
                                    <button
                                        onClick={() => setSearchQuery('')}
                                        className="p-0.5 hover:bg-indigo-700 rounded-full transition-colors ml-0.5 cursor-pointer"
                                    >
                                        <X className="w-3 h-3 text-white/80 hover:text-white" />
                                    </button>
                                </div>
                            )}
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 justify-end">
                            <button
                                onClick={exportTableToExcel}
                                className="px-4 h-10 bg-green-600 text-white rounded-full text-sm font-bold hover:bg-green-700 hover:shadow-md transition-all flex items-center gap-2 whitespace-nowrap"
                            >
                                <FileText className="w-4 h-4" />
                                Export Excel
                            </button>
                            <button
                                onClick={openAdd}
                                className="px-5 h-10 bg-blue-600 text-white rounded-full text-sm font-bold hover:bg-blue-700 hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center gap-2 whitespace-nowrap"
                            >
                                <Plus className="w-4 h-4" />
                                {t('fleet.add_vehicle')}
                            </button>
                        </div>
                    </div>

                    <DataTable
                        columns={columns}
                        data={filteredVehicles}
                        loading={loading}
                        defaultPageSize={25}
                        onRowClick={(row) => openEdit(row)}
                    />
                </div>
            )}

            {/* Fleet Report Tab */}
            {mainTab === 'report' && (
                <div className="space-y-4">
                    {/* Filters */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 flex flex-wrap items-end justify-between gap-4">
                        <div className="flex flex-wrap items-end gap-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-500 mb-1">De la</label>
                                <input type="date" value={reportDateFrom} onChange={e => setReportDateFrom(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-2xl text-sm outline-none focus:border-blue-400" />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-500 mb-1">Până la</label>
                                <input type="date" value={reportDateTo} onChange={e => setReportDateTo(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-2xl text-sm outline-none focus:border-blue-400" />
                            </div>
                            {reportLoading && (
                                <div className="flex items-center gap-2 mb-2 ml-2 text-slate-500">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span className="text-sm">Se actualizează...</span>
                                </div>
                            )}
                        </div>
                        <button
                            onClick={exportTableToExcel}
                            className="px-4 h-10 bg-green-600 text-white rounded-full text-sm font-bold hover:bg-green-700 hover:shadow-md transition-all flex items-center gap-2 whitespace-nowrap"
                        >
                            <FileText className="w-4 h-4" />
                            Export Excel
                        </button>
                    </div>

                    {/* Report Table */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl overflow-hidden shadow-sm">
                        <DataTable 
                            columns={[
                                { key: 'vehicle_name', label: 'Vehicul / Utilaj', render: (r) => <span className="font-semibold text-slate-800 dark:text-white">{r.vehicle_name}</span> },
                                { key: 'registration', label: 'Nr. Inmatriculare', render: (r) => <span className="text-slate-600 dark:text-slate-300">{r.registration}</span> },
                                { key: 'type', label: 'Tip', render: (r) => <span className="text-slate-500">{r.type}</span> },
                                { key: 'days_used', label: 'Zile Lucrate', render: (r) => <div className="text-center"><span className="font-bold text-emerald-700 dark:text-emerald-400 text-xs">{r.days_used}</span></div> },
                                { key: 'days_idle', label: 'Zile Inactive', render: (r) => <div className="text-center"><span className="text-slate-500 text-xs">{r.days_idle}</span></div> },
                                { key: 'total_fuel_liters', label: 'Motorină (L)', render: (r) => <div className="text-center font-bold text-slate-800 dark:text-slate-100">{r.total_fuel_liters > 0 ? `${r.total_fuel_liters} L` : '—'}</div> },
                                { key: 'refuel_events', label: 'Alimentari', render: (r) => <div className="text-center text-slate-600">{r.refuel_events || '—'}</div> },
                                { key: 'last_operator', label: 'Ultimul Operator', render: (r) => <span className="text-slate-600 dark:text-slate-300">{r.last_operator || '—'}</span> }
                            ]}
                            data={reportData}
                            loading={reportLoading}
                            searchable={true}
                            searchPlaceholder="Caută în raport..."
                            footer={
                                reportData.length > 0 ? (
                                    <tr>
                                        <td colSpan={4} className="px-6 py-4 font-bold text-slate-700 dark:text-slate-200 text-left">TOTAL</td>
                                        <td className="px-6 py-4 text-center font-bold text-emerald-700">{reportData.reduce((s, r) => s + r.days_used, 0)}</td>
                                        <td className="px-6 py-4 text-center font-bold text-slate-500">{reportData.reduce((s, r) => s + r.days_idle, 0)}</td>
                                        <td className="px-6 py-4 text-center font-bold text-slate-800 dark:text-slate-100">{reportData.reduce((s, r) => s + r.total_fuel_liters, 0).toFixed(1)} L</td>
                                        <td className="px-6 py-4 text-center font-bold text-slate-600">{reportData.reduce((s, r) => s + r.refuel_events, 0)}</td>
                                        <td className="px-6 py-4" />
                                    </tr>
                                ) : null
                            }
                        />
                    </div>
                </div>
            )}

            {/* Add / Edit Modal */}
            {showModal && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center md:p-6 overflow-hidden" onClick={() => setShowModal(false)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full h-full md:max-w-5xl md:h-[90vh] md:rounded-[22px] rounded-none flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
                        {/* Modal Header */}
                        <div className="ui-sheet-header px-6 py-4 flex justify-between items-center shrink-0">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 tenant-soft border rounded-2xl flex items-center justify-center shrink-0">
                                    <Car className="w-5 h-5 tenant-text" aria-hidden="true" />
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                                        {editingVehicle ? t('fleet.edit_vehicle') : 'Vehicul Nou'}
                                    </h2>
                                    {editingVehicle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{editingVehicle.name} · {editingVehicle.plate_number}</p>}
                                </div>
                            </div>
                            <button type="button" onClick={() => setShowModal(false)} aria-label="Închide fereastra" className="w-9 h-9 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full flex items-center justify-center transition-colors text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200">
                                <X className="w-5 h-5" aria-hidden="true" />
                            </button>
                        </div>

                        {/* Tabs */}
                        <div className="flex px-6 pt-2 border-b border-[var(--ui-separator)] overflow-x-auto hide-scrollbar shrink-0 bg-[var(--ui-surface)]">
                            {[
                                { key: 'info', label: 'Informații' },
                                { key: 'fuel', label: 'Alimentări' },
                                { key: 'km', label: 'Kilometri zilnici' },
                                { key: 'reports', label: 'Rapoarte' },
                                { key: 'sites', label: 'Alocări Șantiere' },
                                { key: 'drivers', label: 'Șoferi / Operatori' },
                                { key: 'documents', label: 'Documente' },
                                { key: 'cleaning', label: 'Curățenie (Poze)' }
                            ].map(tab => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setActiveTab(tab.key)}
                                    style={activeTab === tab.key ? { borderColor: 'var(--tenant-accent)', color: 'var(--tenant-accent-text)' } : undefined}
                                    className={`px-4 py-3 text-sm font-semibold border-b-2 transition-all whitespace-nowrap -mb-px ${
                                        activeTab === tab.key
                                            ? ''
                                            : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:border-black/15 dark:hover:border-white/20'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        <div className="p-6 flex-1 overflow-y-auto overscroll-contain bg-[var(--ui-surface-subtle)] dark:bg-[#161618]">
                            {/* Info Tab */}
                            {activeTab === 'info' && (
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                            {t('common.name')} <span className="text-red-500">*</span>
                                        </label>
                                        <input
                                            value={form.name}
                                            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                                            placeholder={t('fleet.placeholders.name')}
                                            className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-600 rounded-2xl glass-input text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                {t('fleet.plate_number')}
                                            </label>
                                            <input
                                                value={form.plate_number}
                                                onChange={e => setForm(f => ({ ...f, plate_number: e.target.value.toUpperCase() }))}
                                                placeholder={t('fleet.placeholders.plate')}
                                                className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-600 rounded-2xl glass-input text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Serie Șasiu / Utilaj
                                            </label>
                                            <input
                                                value={form.chassis_number}
                                                onChange={e => setForm(f => ({ ...f, chassis_number: e.target.value.toUpperCase() }))}
                                                placeholder="Serie identificare"
                                                className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-600 rounded-2xl glass-input text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
                                            />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                {t('fleet.year')}
                                            </label>
                                            <input
                                                type="number"
                                                value={form.year}
                                                onChange={e => setForm(f => ({ ...f, year: e.target.value }))}
                                                min="1990" max={new Date().getFullYear() + 1}
                                                className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-600 rounded-2xl glass-input text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
                                            />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label htmlFor="fleet-type-select" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                {t('fleet.type')}
                                            </label>
                                            <SearchableSelect
                                                id="fleet-type-select"
                                                showEmptyOption={false}
                                                allowClear={false}
                                                value={form.type}
                                                onChange={(val) => setForm(f => ({ ...f, type: val }))}
                                                placeholder={t('fleet.type')}
                                                searchPlaceholder="Caută tip..."
                                                options={(categories.length > 0
                                                    ? categories.filter(cat => cat.group === (mainTab === 'cars' ? 'car' : 'equipment')).map(cat => ({ value: cat.name, label: cat.name }))
                                                    : VEHICLE_TYPES.filter(vt => mainTab === 'cars' ? CAR_TYPES.includes(vt) : !CAR_TYPES.includes(vt)).map(vt => ({ value: vt, label: t(`fleet.types.${vt}`) }))
                                                )}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="fleet-status-select" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                {t('fleet.status')}
                                            </label>
                                            <SearchableSelect
                                                id="fleet-status-select"
                                                showEmptyOption={false}
                                                allowClear={false}
                                                value={form.status}
                                                onChange={(val) => setForm(f => ({ ...f, status: val }))}
                                                placeholder={t('fleet.status')}
                                                searchPlaceholder="Caută status..."
                                                options={VEHICLE_STATUSES.map(vs => ({ value: vs, label: t(`fleet.statuses.${vs}`) }))}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">{t('fleet_modal.notes')}</label>
                                        <textarea
                                            value={form.notes}
                                            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                                            rows={3}
                                            placeholder={t('fleet.placeholders.notes')}
                                            className="w-full px-3 py-2.5 border border-slate-200 dark:border-slate-600 rounded-2xl glass-input text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 resize-none"
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Sites Tab */}
                            {activeTab === 'sites' && (
                                <div className="space-y-2">
                                    <div className="mb-3">
                                        <p className="text-sm text-slate-500 dark:text-slate-400 mb-2">
                                            {t('fleet.sites_desc')}
                                        </p>
                                        <label className="flex items-center gap-2 cursor-pointer w-fit">
                                            <input
                                                type="checkbox"
                                                checked={filteredSites.length > 0 && filteredSites.every(s => selectedSiteIds.includes(s.id))}
                                                onChange={(e) => {
                                                    const allIds = filteredSites.map(s => s.id);
                                                    if (e.target.checked) {
                                                        setSelectedSiteIds([...new Set([...selectedSiteIds, ...allIds])]);
                                                    } else {
                                                        setSelectedSiteIds(selectedSiteIds.filter(id => !allIds.includes(id)));
                                                    }
                                                }}
                                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                            />
                                            <span className="text-xs font-bold text-blue-600 dark:text-blue-400">Selectează Toate</span>
                                        </label>
                                    </div>
                                    <div className="relative mb-4">
                                        <input type="text" placeholder="Caută șantier..." value={siteSearch} onChange={e => setSiteSearch(e.target.value)} className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
                                    </div>
                                    {filteredSites.length === 0 ? (
                                        <p className="text-sm text-slate-400 text-center py-8">{t('common.no_data')}</p>
                                    ) : (
                                        filteredSites.map(s => (
                                            <label
                                                key={s.id}
                                                style={selectedSiteIds.includes(s.id) ? { borderColor: 'var(--tenant-accent-border)', backgroundColor: 'var(--tenant-accent-soft)' } : undefined}
                                                className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition-colors ${selectedSiteIds.includes(s.id) ? '' : 'bg-[var(--ui-surface)] border-[var(--ui-separator)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'}`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={selectedSiteIds.includes(s.id)}
                                                    onChange={() => toggleId(s.id, selectedSiteIds, setSelectedSiteIds)}
                                                    className="w-4 h-4 rounded"
                                                />
                                                <div className="flex-1 flex items-center justify-between gap-3 min-w-0">
                                                    <div className="min-w-0">
                                                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{s.name}</p>
                                                        {s.county && <p className="text-xs text-slate-400 truncate">{s.county}</p>}
                                                    </div>
                                                    <div className="text-xs text-slate-500 font-medium bg-[var(--ui-surface)] px-2.5 py-1 rounded-full border border-[var(--ui-separator)] whitespace-nowrap shrink-0 tabular-nums">
                                                        <span className="tenant-text font-bold">{s.assigned_workers || 0}</span> Muncitori
                                                    </div>
                                                </div>
                                            </label>
                                        ))
                                    )}
                                </div>
                            )}

                            {/* Drivers Tab */}
                            {activeTab === 'drivers' && (
                                <div className="space-y-2">
                                    <div className="mb-3">
                                        <p className="text-sm text-slate-500 dark:text-slate-400 mb-2">
                                            {t('fleet.drivers_desc')}
                                        </p>
                                        <label className="flex items-center gap-2 cursor-pointer w-fit">
                                            <input
                                                type="checkbox"
                                                checked={filteredUsers.length > 0 && filteredUsers.every(u => selectedUserIds.includes(u.id))}
                                                onChange={(e) => {
                                                    const allIds = filteredUsers.map(u => u.id);
                                                    if (e.target.checked) {
                                                        setSelectedUserIds([...new Set([...selectedUserIds, ...allIds])]);
                                                    } else {
                                                        setSelectedUserIds(selectedUserIds.filter(id => !allIds.includes(id)));
                                                    }
                                                }}
                                                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                            />
                                            <span className="text-xs font-bold text-blue-600 dark:text-blue-400">Selectează Toți</span>
                                        </label>
                                    </div>
                                    <div className="relative mb-4">
                                        <input type="text" placeholder="Caută șofer/operator..." value={userSearch} onChange={e => setUserSearch(e.target.value)} className="w-full px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
                                    </div>
                                    {filteredUsers.length === 0 ? (
                                        <p className="text-sm text-slate-400 text-center py-8">{t('common.no_data')}</p>
                                    ) : (
                                        filteredUsers.map(u => (
                                            <label
                                                key={u.id}
                                                style={selectedUserIds.includes(u.id) ? { borderColor: 'var(--tenant-accent-border)', backgroundColor: 'var(--tenant-accent-soft)' } : undefined}
                                                className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition-colors ${selectedUserIds.includes(u.id) ? '' : 'bg-[var(--ui-surface)] border-[var(--ui-separator)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'}`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={selectedUserIds.includes(u.id)}
                                                    onChange={() => toggleId(u.id, selectedUserIds, setSelectedUserIds)}
                                                    className="w-4 h-4 rounded"
                                                />
                                                <div className="min-w-0">
                                                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{u.last_name} {u.first_name}</p>
                                                    <p className="text-xs text-slate-400 tabular-nums">{u.employee_code} · {u.role_name}</p>
                                                </div>
                                            </label>
                                        ))
                                    )}
                                </div>
                            )}

                            {/* Documents Tab */}
                            {activeTab === 'documents' && editingVehicle && (
                                <div className="space-y-4">
                                    <div className="ui-inset-card flex justify-between items-center p-4 rounded-2xl gap-3">
                                        <div>
                                            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">Documente Mașină</h3>
                                            <p className="text-xs text-slate-500 dark:text-slate-400">Adaugă taloane, chitanțe, asigurări.</p>
                                        </div>
                                        <button type="button" onClick={() => setShowDocModal(true)} className="ui-btn-secondary shrink-0">
                                            <UploadCloud className="w-4 h-4 tenant-text" aria-hidden="true" />
                                            Adaugă Document
                                        </button>
                                    </div>
                                    {editingVehicle.documents && editingVehicle.documents.length > 0 ? (
                                        <div className="space-y-2">
                                            {(typeof editingVehicle.documents === 'string' ? JSON.parse(editingVehicle.documents) : editingVehicle.documents).map(doc => {
                                                const isExpired = doc.expiry_date && new Date(doc.expiry_date) < new Date();
                                                const isExpiringSoon = !isExpired && doc.expiry_date && (new Date(doc.expiry_date) < new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
                                                return (
                                                <div key={doc.id} className={`flex justify-between items-center p-3 border rounded-2xl transition-colors ${
                                                    isExpired ? 'border-red-300 bg-red-50/50 dark:border-red-800/60 dark:bg-red-950/30' : isExpiringSoon ? 'border-orange-300 bg-orange-50/50 dark:border-amber-800/60 dark:bg-amber-950/30' : 'border-[var(--ui-separator)] bg-[var(--ui-surface)] hover:bg-black/[0.02] dark:hover:bg-white/[0.04]'
                                                }`}>
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <FileText className={`w-5 h-5 shrink-0 ${isExpired ? 'text-red-500' : isExpiringSoon ? 'text-orange-500' : 'tenant-text'}`} />
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <button type="button" onClick={() => setPreviewDoc({url: doc.url, name: doc.name})} className="text-sm font-medium text-slate-800 dark:text-slate-100 hover:underline truncate">
                                                                    {doc.name}
                                                                </button>
                                                                {isExpired && <span className="text-[10px] font-bold text-red-600 dark:text-red-300 bg-red-100 dark:bg-red-950/60 px-1.5 py-0.5 rounded uppercase">Expirat</span>}
                                                                {isExpiringSoon && <span className="text-[10px] font-bold text-orange-600 dark:text-amber-300 bg-orange-100 dark:bg-amber-950/60 px-1.5 py-0.5 rounded uppercase">Expiră curând</span>}
                                                            </div>
                                                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                                                Adăugat: {doc.uploaded_at}
                                                                {doc.expiry_date && <span className="ml-2 font-medium">| Expiră la: {doc.expiry_date}</span>}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <button type="button" onClick={() => { setEditingDocId(doc.id); setDocForm({ name: doc.name || '', expiry_date: doc.expiry_date || '' }); setShowDocModal(true); }} className="p-2 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full text-slate-400 hover:text-[var(--tenant-accent-text)] transition-colors" title="Editează detalii">
                                                            <Edit2 className="w-4 h-4" />
                                                        </button>
                                                        <button type="button" onClick={() => window.open(doc.url?.startsWith('http') ? doc.url : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${doc.url}`, "_blank")} title="Deschide într-o filă nouă" className="p-2 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full text-slate-400 hover:text-[var(--tenant-accent-text)] transition-colors">
                                                            <ExternalLink className="w-4 h-4" />
                                                        </button>
                                                        <button type="button" onClick={() => handleDeleteDoc(doc.id)} className="p-2 hover:bg-red-100 dark:hover:bg-red-950/50 rounded-full text-slate-400 hover:text-red-600 transition-colors" title="Șterge document">
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            )})}
                                        </div>
                                    ) : (
                                        <div className="text-center py-6 text-sm text-slate-400">Niciun document încărcat.</div>
                                    )}
                                </div>
                            )}

                            {/* Fuel Tab */}
                            {activeTab === 'fuel' && (
                                editingVehicle ? (
                                    <VehicleFuelTab vehicleId={editingVehicle.id} sites={sites} t={t} />
                                ) : (
                                    <div className="flex flex-col items-center justify-center py-12 text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-2xl mt-4">
                                        <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mb-4 text-blue-500">
                                            <Save className="w-6 h-6" />
                                        </div>
                                        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Salvează vehiculul</h3>
                                        <p className="text-slate-500 dark:text-slate-400 max-w-sm text-sm">Te rugăm să salvezi acest vehicul nou înainte de a adăuga alimentări pentru el.</p>
                                    </div>
                                )
                            )}

                            {/* KM Tab */}
                            {activeTab === 'km' && (
                                editingVehicle ? (
                                    <VehicleKmTab vehicleId={editingVehicle.id} sites={sites} t={t} />
                                ) : (
                                    <div className="flex flex-col items-center justify-center py-12 text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-2xl mt-4">
                                        <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mb-4 text-blue-500">
                                            <Save className="w-6 h-6" />
                                        </div>
                                        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Salvează vehiculul</h3>
                                        <p className="text-slate-500 dark:text-slate-400 max-w-sm text-sm">Te rugăm să salvezi acest vehicul nou înainte de a adăuga kilometri parcurși.</p>
                                    </div>
                                )
                            )}

                            {/* Reports Tab */}
                            {activeTab === 'reports' && (
                                editingVehicle ? (
                                    <VehicleReportsTab vehicleId={editingVehicle.id} sites={sites} t={t} />
                                ) : (
                                    <div className="flex flex-col items-center justify-center py-12 text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-2xl mt-4">
                                        <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mb-4 text-blue-500">
                                            <Save className="w-6 h-6" />
                                        </div>
                                        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Salvează vehiculul</h3>
                                        <p className="text-slate-500 dark:text-slate-400 max-w-sm text-sm">Rapoartele vor fi disponibile după ce salvezi vehiculul și adaugi date.</p>
                                    </div>
                                )
                            )}

                            {activeTab === 'cleaning' && (
                                editingVehicle ? (
                                    <AdminVehicleCleaning vehicleId={editingVehicle.id} vehicleName={editingVehicle.name} />
                                ) : (
                                    <div className="flex flex-col items-center justify-center py-12 text-center bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-2xl mt-4">
                                        <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mb-4 text-blue-500">
                                            <Save className="w-6 h-6" />
                                        </div>
                                        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Salvează vehiculul</h3>
                                        <p className="text-slate-500 dark:text-slate-400 max-w-sm text-sm">Pozele de curățenie vor fi disponibile după ce salvezi vehiculul.</p>
                                    </div>
                                )
                            )}

                        </div>

                        {/* Footer */}
                        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[var(--ui-separator)] bg-[var(--ui-surface)] shrink-0 mt-auto">
                            {['info', 'sites', 'drivers'].includes(activeTab) ? (
                                <>
                                    <button type="button" onClick={() => setShowModal(false)} className="ui-btn-secondary h-10 px-5">
                                        {t('common.cancel')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleSave}
                                        disabled={saving || !form.name?.trim()}
                                        className="ui-btn-primary h-10 px-5 disabled:opacity-60 disabled:cursor-not-allowed"
                                    >
                                        {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                                        {t('common.save')}
                                    </button>
                                </>
                            ) : (
                                <button type="button" onClick={() => setShowModal(false)} className="ui-btn-secondary h-10 px-5">
                                    Închide
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirm Modal */}
            {deleteTarget && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setDeleteTarget(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] max-w-md w-full p-6" onClick={e => e.stopPropagation()}>
                        <h2 className="text-lg font-bold text-[var(--ui-label)] mb-2">{t('common.delete_confirm')}</h2>
                        <p className="text-[var(--ui-label-secondary)] text-sm mb-6">
                            {t('fleet.delete_confirm_msg')} <strong>{deleteTarget.name}</strong>? {t('common.cannot_be_undone')}
                        </p>
                        <div className="flex justify-end gap-3 flex-wrap">
                            <button type="button" onClick={() => setDeleteTarget(null)} className="ui-btn-secondary">
                                {t('common.cancel')}
                            </button>
                            <button type="button" onClick={() => handleDelete(deleteTarget.id)} className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-2xl transition-colors shadow-sm">
                                {t('common.delete')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Document Preview Modal */}
            {previewDoc && (
                <div className="fixed inset-0 ui-sheet-backdrop z-[100] flex items-center justify-center p-4 md:p-8 overscroll-contain" onClick={() => setPreviewDoc(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-5xl h-[85vh] rounded-[22px] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="ui-sheet-header flex justify-between items-center p-4 px-6 shrink-0">
                            <h3 className="font-semibold text-[var(--ui-label)] flex items-center gap-2">
                                <FileText className="w-4 h-4 text-blue-500"/> 
                                {previewDoc.isMultiple 
                                    ? `${previewDoc.docs[previewDoc.currentIndex].name || 'Document'} (${previewDoc.currentIndex + 1} / ${previewDoc.docs.length})`
                                    : previewDoc.name}
                            </h3>
                            <div className="flex items-center gap-2">
                                {previewDoc.isMultiple && previewDoc.docs.length > 1 && (
                                    <>
                                        <button 
                                            disabled={previewDoc.currentIndex === 0}
                                            onClick={() => setPreviewDoc(p => ({ ...p, currentIndex: p.currentIndex - 1 }))} 
                                            className="p-1.5 disabled:opacity-50 hover:bg-white dark:hover:bg-slate-700 rounded-full text-slate-500 hover:text-blue-600 transition-colors"
                                        >
                                            <ChevronLeft className="w-5 h-5" />
                                        </button>
                                        <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
                                            {previewDoc.currentIndex + 1} / {previewDoc.docs.length}
                                        </span>
                                        <button 
                                            disabled={previewDoc.currentIndex === previewDoc.docs.length - 1}
                                            onClick={() => setPreviewDoc(p => ({ ...p, currentIndex: p.currentIndex + 1 }))} 
                                            className="p-1.5 disabled:opacity-50 hover:bg-white dark:hover:bg-slate-700 rounded-full text-slate-500 hover:text-blue-600 transition-colors"
                                        >
                                            <ChevronRight className="w-5 h-5" />
                                        </button>
                                        <div className="w-px h-6 bg-slate-300 dark:bg-slate-700 mx-2" />
                                    </>
                                )}
                                <button 
                                    onClick={() => {
                                        const docUrl = previewDoc.isMultiple ? previewDoc.docs[previewDoc.currentIndex].url : previewDoc.url;
                                        const fullUrl = docUrl?.startsWith('http') ? docUrl : docUrl?.startsWith('/api') ? docUrl : `/api${docUrl}`;
                                        window.open(fullUrl, '_blank');
                                    }} 
                                    className="p-1.5 hover:bg-white dark:hover:bg-slate-700 rounded-full text-slate-500 hover:text-blue-600 transition-colors" title="Deschide / Descarcă"
                                >
                                    <Download className="w-5 h-5" />
                                </button>
                                <button onClick={() => setPreviewDoc(null)} className="p-1.5 hover:bg-white dark:hover:bg-slate-700 rounded-full text-slate-500 hover:text-red-500 transition-colors" title="Închide">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                        </div>
                        <div className="flex-1 bg-slate-100 dark:bg-slate-950 p-2 md:p-4 overflow-hidden relative">
                            {(() => {
                                const docUrl = previewDoc.isMultiple ? previewDoc.docs[previewDoc.currentIndex].url : previewDoc.url;
                                const fullUrl = docUrl?.startsWith('http') ? docUrl : docUrl?.startsWith('/api') ? docUrl : `/api${docUrl}`;
                                const isPdf = isPdfUrl(fullUrl);
                                
                                return isPdf ? (
                                    <iframe 
                                        src={fullUrl} 
                                        className="w-full h-full bg-white rounded-2xl border border-slate-200 dark:border-slate-800 shadow-inner block" 
                                        title="Document Preview" 
                                    />
                                ) : (
                                    <img 
                                        src={fullUrl} 
                                        alt="Document" 
                                        className="w-full h-full object-contain bg-white rounded-2xl border border-slate-200 dark:border-slate-800 shadow-inner" 
                                    />
                                );
                            })()}
                        </div>
                    </div>
                </div>
            )}

            {/* Daily Log Modal for Equipment */}
            {showLogModal && logEquipment && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4" onClick={() => setShowLogModal(false)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4">Pontaj Zilnic Utilaj: {logEquipment.name}</h2>
                        
                        <div className="space-y-4 mb-6">
                            <div>
                                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Dată</label>
                                <input type="date" value={logForm.date} onChange={e => setLogForm(f => ({ ...f, date: e.target.value }))} className="w-full px-3.5 py-2.5 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-2xl text-sm outline-none focus:border-[var(--tenant-accent)]" />
                            </div>
                            
                            <div>
                                <label htmlFor="fleet-log-site" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Proiect / Șantier</label>
                                <SearchableSelect
                                    id="fleet-log-site"
                                    hideSearch={false}
                                    value={logForm.site_id}
                                    onChange={(val) => setLogForm(f => ({ ...f, site_id: val }))}
                                    placeholder="-- Neselectat --"
                                    emptyLabel="-- Neselectat --"
                                    searchPlaceholder="Caută șantier..."
                                    options={sites.filter(s => (logEquipment.site_ids || []).includes(s.id)).map(s => ({ value: s.id, label: s.name }))}
                                />
                                <div className="text-[11px] text-slate-400 mt-1">Poți selecta doar șantierele la care este alocat pe tab-ul general.</div>
                            </div>

                            <div>
                                <label htmlFor="fleet-log-operator" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Operator</label>
                                <SearchableSelect
                                    id="fleet-log-operator"
                                    hideSearch={false}
                                    value={logForm.operator_id}
                                    onChange={(val) => setLogForm(f => ({ ...f, operator_id: val }))}
                                    placeholder="-- Neselectat --"
                                    emptyLabel="-- Neselectat --"
                                    searchPlaceholder="Caută operator..."
                                    options={users.filter(u => (logEquipment.user_ids || []).includes(u.id)).map(u => ({ value: u.id, label: `${u.last_name} ${u.first_name}` }))}
                                />
                            </div>

                            <label className="ui-inset-card flex items-center gap-3 p-3 rounded-2xl cursor-pointer">
                                <input type="checkbox" checked={logForm.is_used} onChange={e => setLogForm(f => ({ ...f, is_used: e.target.checked }))} className="w-5 h-5 rounded" />
                                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">Utilajul a fost folosit</span>
                            </label>

                            <div className="ui-inset-card flex gap-4 p-3 rounded-2xl overflow-hidden">
                                <label className="flex items-center gap-3 cursor-pointer shrink-0">
                                    <input type="checkbox" checked={logForm.refueled} onChange={e => setLogForm(f => ({ ...f, refueled: e.target.checked }))} className="w-5 h-5 rounded" />
                                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">Alimentat?</span>
                                </label>
                                {logForm.refueled && (
                                    <div className="flex-1 flex gap-2 items-center">
                                        <input type="number" min="0" step="0.1" value={logForm.refuel_liters} onChange={e => setLogForm(f => ({ ...f, refuel_liters: e.target.value }))} placeholder="0" className="w-full px-3 py-1.5 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full text-sm outline-none focus:border-[var(--tenant-accent)]" />
                                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Litri</span>
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Observații</label>
                                <textarea value={logForm.notes} onChange={e => setLogForm(f => ({ ...f, notes: e.target.value }))} placeholder="Probleme tehnice, accidente..." rows={2} className="w-full px-3.5 py-2.5 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-2xl text-sm outline-none focus:border-[var(--tenant-accent)] resize-none"></textarea>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-2 border-t border-[var(--ui-separator)]">
                            <button type="button" onClick={() => setShowLogModal(false)} className="ui-btn-secondary h-10 px-5">
                                Anulează
                            </button>
                            <button type="button" onClick={handleSaveLog} className="ui-btn-primary h-10 px-5">
                                Salvează Pontaj
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Document Upload Modal */}
            {showDocModal && (
                <div className="fixed inset-0 ui-sheet-backdrop z-[60] flex items-center justify-center p-4 overscroll-contain" onClick={() => { setShowDocModal(false); setEditingDocId(null); setDocForm({ name: '', expiry_date: '' }); }}>
                    <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-lg font-bold text-[var(--ui-label)]">{editingDocId ? 'Editează Document' : 'Adaugă Document'}</h2>
                            <button type="button" aria-label="Închide" onClick={() => { setShowDocModal(false); setEditingDocId(null); setDocForm({ name: '', expiry_date: '' }); }} className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full"><X className="w-5 h-5 text-slate-400" /></button>
                        </div>
                        
                        <div className="space-y-4 mb-6">
                            {!editingDocId && (
                                <div>
                                    <label className="block text-sm font-semibold text-[var(--ui-label-secondary)] mb-1.5">Alege Fișierul *</label>
                                    <div className="relative group cursor-pointer">
                                        <input 
                                            type="file" 
                                            accept=".pdf,image/*" 
                                            onChange={(e) => setDocFile(e.target.files[0])} 
                                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                                        />
                                        <div className={`flex flex-col items-center justify-center p-6 border-2 border-dashed rounded-2xl transition-colors ${docFile ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/20' : 'border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] group-hover:bg-black/[0.04] dark:group-hover:bg-white/[0.06]'}`}>
                                            <UploadCloud className={`w-8 h-8 mb-2 ${docFile ? 'text-blue-500' : 'text-slate-400'}`} />
                                            <p className={`text-sm font-semibold text-center ${docFile ? 'text-blue-700 dark:text-blue-400' : 'text-[var(--ui-label-secondary)]'}`}>
                                                {docFile ? docFile.name : 'Apasă aici pentru a alege un document'}
                                            </p>
                                            {!docFile && <p className="text-xs text-[var(--ui-label-tertiary)] mt-1">PDF sau Imagine, maxim 10 MB</p>}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="block text-sm font-semibold text-[var(--ui-label-secondary)] mb-1.5">Denumire Document (Opțional)</label>
                                <input type="text" value={docForm.name} onChange={e => setDocForm(f => ({ ...f, name: e.target.value }))} placeholder="Ex: RCA Generali 2026" className="w-full px-3 py-2 bg-[var(--ui-surface)] text-[var(--ui-label)] border border-[var(--ui-separator-strong)] rounded-2xl text-sm outline-none focus:border-[var(--tenant-accent)]" />
                                <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-1">Dacă lași gol, se va folosi numele original al fișierului.</p>
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-[var(--ui-label-secondary)] mb-1.5">Dată Expirare (Opțional)</label>
                                <input type="date" value={docForm.expiry_date} onChange={e => setDocForm(f => ({ ...f, expiry_date: e.target.value }))} className="w-full px-3 py-2 bg-[var(--ui-surface)] text-[var(--ui-label)] border border-[var(--ui-separator-strong)] rounded-2xl text-sm outline-none focus:border-[var(--tenant-accent)] [color-scheme:light] dark:[color-scheme:dark]" />
                                <p className="text-[11px] text-[var(--ui-label-tertiary)] mt-1">Vei primi alerte cu 30 de zile înainte de expirare.</p>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3">
                            <button type="button" onClick={() => { setShowDocModal(false); setEditingDocId(null); setDocForm({ name: '', expiry_date: '' }); }} className="ui-btn-secondary">
                                Anulează
                            </button>
                            <button type="button" onClick={editingDocId ? handleSaveDocEdit : handleUploadDoc} disabled={uploadingDoc || (!editingDocId && !docFile)} className="ui-btn-primary flex items-center gap-2 disabled:opacity-50">
                                {uploadingDoc && <Loader2 className="w-4 h-4 animate-spin" />}
                                {editingDocId ? 'Salvează Modificări' : 'Salvează Document'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Category Add / Edit Modal */}
            {showCatModal && (
                <div className="fixed inset-0 ui-sheet-backdrop z-[60] flex items-center justify-center p-4" onClick={() => setShowCatModal(false)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet rounded-[22px] w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="ui-sheet-header px-6 py-4 flex justify-between items-center shrink-0">
                            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{editingCat ? 'Editează Categoria' : 'Adaugă Categorie'}</h2>
                            <button type="button" onClick={() => setShowCatModal(false)} aria-label="Închide" className="w-8 h-8 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full flex items-center justify-center"><X className="w-5 h-5 text-slate-400" aria-hidden="true" /></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div>
                                <label htmlFor="cat-name-input" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Nume Categorie <span className="text-red-500">*</span></label>
                                <input id="cat-name-input" value={catForm.name} onChange={e => setCatForm(f => ({...f, name: e.target.value}))} placeholder="Ex: Macara Turn" className="w-full px-3.5 py-2.5 border border-black/[0.12] dark:border-white/[0.14] rounded-2xl bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-white text-sm focus:outline-none focus:border-[var(--tenant-accent)]" />
                            </div>
                            <div>
                                <label htmlFor="cat-group-select" className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Grup</label>
                                <SearchableSelect
                                    id="cat-group-select"
                                    showEmptyOption={false}
                                    allowClear={false}
                                    value={catForm.group}
                                    onChange={(val) => setCatForm(f => ({...f, group: val}))}
                                    placeholder="Selectează grup..."
                                    searchPlaceholder="Caută grup..."
                                    options={[
                                        { value: 'equipment', label: 'Utilaj / Echipament' },
                                        { value: 'car', label: 'Mașină (Flotă Auto)' },
                                    ]}
                                />
                            </div>
                            <div className="flex justify-end gap-3 pt-4 border-t border-[var(--ui-separator)]">
                                <button type="button" onClick={() => setShowCatModal(false)} className="ui-btn-secondary h-10 px-5">Anulează</button>
                                <button type="button" onClick={handleSaveCat} disabled={savingCat} className="ui-btn-primary h-10 px-5 disabled:opacity-50">
                                    {savingCat && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} Salvează
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
