import { useState, useEffect, useCallback } from 'react'
import { useAdminStore } from '../../store/adminStore'
import { useUIStore } from '../../store/uiStore'
import { useTranslation } from 'react-i18next'
import DataTable from '../../components/DataTable'
import SearchableSelect from '../../components/SearchableSelect'
import {
    Users, Plus, Search, Trash2, Edit3, Building2,
    Loader2, UserPlus, X, Check, ChevronDown, Shield
} from 'lucide-react'

export default function TeamsManagement() {
    const { t } = useTranslation()
    const { token } = useAdminStore()
    const { showDialog } = useUIStore()
    const [teams, setTeams] = useState([])
    const [loading, setLoading] = useState(true)
    const [users, setUsers] = useState([])
    const [sites, setSites] = useState([])

    // Create / Edit form
    const [showModal, setShowModal] = useState(false)
    const [editingTeamId, setEditingTeamId] = useState(null)
    const [editingSiteName, setEditingSiteName] = useState('')
    const [newName, setNewName] = useState('')
    const [newLeader, setNewLeader] = useState('')
    const [newSite, setNewSite] = useState('')
    const [newMembers, setNewMembers] = useState([])
    const [searchQ, setSearchQ] = useState('')
    const [globalSearch, setGlobalSearch] = useState('')
    const [saving, setSaving] = useState(false)
    const [formError, setFormError] = useState('')
    const [expandedTeam, setExpandedTeam] = useState(null)

    const api = useCallback(async (url, opts = {}) => {
        const r = await fetch(`/api${url}`, {
            ...opts,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...opts.headers },
        })
        if (!r.ok) {
            const text = await r.text()
            let msg = text || 'Eroare'
            try {
                const parsed = JSON.parse(text)
                if (typeof parsed?.detail === 'string') msg = parsed.detail
            } catch { }
            throw new Error(msg)
        }
        return r.json()
    }, [token])

    const fetchTeams = useCallback(async () => {
        try {
            setLoading(true)
            const data = await api('/admin/teams/')
            setTeams(data.teams || [])
        } catch (e) { console.error(e) }
        finally { setLoading(false) }
    }, [api])

    const fetchUsers = useCallback(async () => {
        try {
            const data = await api('/admin/teams/available-users')
            setUsers(data.users || [])
        } catch (e) { console.error(e) }
    }, [api])

    const fetchSites = useCallback(async () => {
        try {
            const data = await api('/admin/sites/?page_size=1000&status=active')
            setSites((data.sites || []).filter(s => s.status === 'active'))
        } catch (e) { console.error(e) }
    }, [api])

    useEffect(() => {
        fetchTeams()
        fetchUsers()
        fetchSites()
    }, [fetchTeams, fetchUsers, fetchSites])

    const handleSave = async () => {
        setFormError('')
        const trimmedName = newName.trim()
        if (!trimmedName || trimmedName.length < 2) {
            setFormError('Te rugăm să introduci numele echipei (minim 2 caractere).')
            return
        }
        setSaving(true)
        try {
            const payload = {
                name: trimmedName,
                team_leader_id: newLeader || null,
                site_id: newSite || null,
                member_ids: newMembers,
            }
            if (editingTeamId) {
                await api(`/admin/teams/${editingTeamId}`, { method: 'PUT', body: JSON.stringify(payload) })
            } else {
                await api('/admin/teams/', { method: 'POST', body: JSON.stringify(payload) })
            }
            setShowModal(false)
            setEditingTeamId(null)
            setEditingSiteName('')
            setNewName('')
            setNewLeader('')
            setNewSite('')
            setNewMembers([])
            setSearchQ('')
            setFormError('')
            fetchTeams()
        } catch (e) {
            console.error(e)
            setFormError(e.message || 'A apărut o eroare la salvarea echipei')
        } finally { setSaving(false) }
    }

    const handleUpdate = async (teamId, data) => {
        try {
            await api(`/admin/teams/${teamId}`, { method: 'PATCH', body: JSON.stringify(data) })
            fetchTeams()
        } catch (e) { console.error(e) }
    }

    const openEditModal = (team) => {
        setEditingTeamId(team.id)
        setEditingSiteName(team.site_name || '')
        setNewName(team.name || '')
        setNewLeader(team.team_leader_id || '')
        setNewSite(team.site_id || '')
        setNewMembers((team.members || []).map(m => m.user_id))
        setSearchQ('')
        setFormError('')
        setShowModal(true)
    }

    const handleDelete = async (teamId) => {
        showDialog({
            type: 'danger',
            title: t('teams.delete.title'),
            message: t('teams.delete.message'),
            confirmText: t('common.delete'),
            onConfirm: async () => {
                try {
                    await api(`/admin/teams/${teamId}`, { method: 'DELETE' })
                    fetchTeams()
                } catch (e) { console.error(e) }
            }
        })
    }

    const handleSetMembers = async (teamId, memberIds) => {
        try {
            await api(`/admin/teams/${teamId}/members`, {
                method: 'PUT',
                body: JSON.stringify(memberIds)
            })
            fetchTeams()
        } catch (e) { console.error(e) }
    }

    const leaderRoleCodes = ['TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'LOGISTICA']
    const managerLeaders = users.filter(u => leaderRoleCodes.includes(u.role_code))
    const workerLeaders = users.filter(u => !leaderRoleCodes.includes(u.role_code))

    const columns = [
        {
            key: 'name', label: t('teams.team_name'), sortable: true,
            render: (team) => (
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 tenant-soft tenant-text rounded-full flex items-center justify-center">
                        <Users className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <span className="font-bold text-slate-900 dark:text-white">{team.name}</span>
                </div>
            )
        },
        {
            key: 'team_leader_name', label: t('teams.team_leader_label'), sortable: true,
            render: (team) => (
                team.team_leader_id ? (
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <Shield className="w-3.5 h-3.5 text-slate-400" />
                        <span>{team.team_leader_name}</span>
                    </div>
                ) : <span className="text-slate-400">Fără șef</span>
            )
        },
        {
            key: 'site_name', label: 'Șantier', sortable: true,
            render: (team) => (
                team.site_name ? (
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>{team.site_name}</span>
                    </div>
                ) : <span className="text-slate-400">—</span>
            )
        },
        {
            key: 'member_count', label: t('teams.members'), sortable: true,
            render: (team) => (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {team.member_count}
                </span>
            )
        },
        {
            key: 'actions', label: t('common.actions'),
            render: (team) => (
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        aria-label={`Editează echipa ${team.name}`}
                        onClick={(e) => { e.stopPropagation(); openEditModal(team) }}
                        className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-full transition-colors"
                    >
                        <Edit3 className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        aria-label={`Șterge echipa ${team.name}`}
                        onClick={(e) => { e.stopPropagation(); handleDelete(team.id) }}
                        className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 text-red-400 hover:text-red-600 dark:hover:text-red-400 rounded-full transition-colors"
                    >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                </div>
            )
        }
    ]

    const filteredTeams = teams.filter(t => !globalSearch || t.name.toLowerCase().includes(globalSearch.toLowerCase()) || (t.team_leader_name && t.team_leader_name.toLowerCase().includes(globalSearch.toLowerCase())))

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
            <div className="mb-5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{t('teams.title')}</h1>
            </div>
            <div className="ui-card overflow-hidden">
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 border-b border-black/[0.06] dark:border-white/[0.08]">
                    <div className="relative group flex items-center w-full sm:w-auto">
                        <div className="absolute left-3.5 text-slate-400 group-focus-within:text-[var(--tenant-accent-text)] transition-colors">
                            <Search className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <input
                            type="text"
                            value={globalSearch}
                            onChange={e => setGlobalSearch(e.target.value)}
                            placeholder="Caută echipă..."
                            aria-label="Caută echipă"
                            className="w-full sm:w-64 md:w-80 h-10 pl-10 pr-[72px] bg-black/[0.04] dark:bg-white/[0.08] text-sm text-slate-900 dark:text-slate-100 border border-transparent focus:border-[var(--tenant-accent)] focus:bg-white dark:focus:bg-[#1c1c1e] rounded-full focus:ring-4 focus:ring-[var(--tenant-accent-soft)] outline-none transition-all"
                        />
                        {globalSearch && (
                            <div
                                style={{ backgroundColor: 'var(--tenant-accent)', color: 'var(--tenant-accent-fg)' }}
                                className="absolute right-1.5 flex items-center gap-1 px-2 py-1 rounded-full shadow-sm"
                            >
                                <span className="text-[10px] font-bold tabular-nums">
                                    {filteredTeams.length}/{teams.length}
                                </span>
                                <button type="button" aria-label="Șterge căutarea" onClick={() => setGlobalSearch('')} className="p-0.5 hover:bg-black/15 rounded-full transition-colors ml-0.5">
                                    <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => { setEditingTeamId(null); setEditingSiteName(''); setNewName(''); setNewLeader(''); setNewSite(''); setNewMembers([]); setSearchQ(''); setFormError(''); setShowModal(true) }}
                        className="ui-btn-primary flex items-center gap-1.5 px-5 h-10 rounded-full text-sm font-semibold whitespace-nowrap"
                    >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        {t('teams.new_team')}
                    </button>
                </div>

                <DataTable columns={columns} data={filteredTeams} loading={loading} />
            </div>

            {/* Create / Edit Modal */}
            {showModal && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain">
                    <div role="dialog" aria-modal="true" aria-labelledby="team-modal-title" className="ui-sheet max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto overscroll-contain">
                        <div className="flex items-center justify-between mb-4">
                            <h2 id="team-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">{editingTeamId ? 'Editare Echipă' : t('teams.new_team')}</h2>
                            <button type="button" aria-label="Închide" onClick={() => setShowModal(false)} className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full transition-colors">
                                <X className="w-5 h-5 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5">{t('teams.team_name')}</label>
                                <input
                                    type="text" value={newName} onChange={e => setNewName(e.target.value)}
                                    placeholder={t('teams.placeholders.name')}
                                    className={`w-full px-4 py-2.5 bg-white dark:bg-white/[0.06] text-slate-900 dark:text-white border rounded-xl focus:border-[var(--tenant-accent)] focus:ring-4 focus:ring-[var(--tenant-accent-soft)] outline-none ${!newName.trim() && formError ? 'border-red-400 bg-red-50/40' : 'border-black/[0.12] dark:border-white/[0.14]'}`}
                                />
                            </div>

                            <div>
                                <label htmlFor="team-leader-select" className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5">{t('teams.team_leader_label')} (Opțional)</label>
                                <SearchableSelect
                                    id="team-leader-select"
                                    hideSearch={false}
                                    value={newLeader}
                                    onChange={setNewLeader}
                                    placeholder="Fără șef alocat"
                                    emptyLabel="Fără șef alocat"
                                    searchPlaceholder="Caută șef după nume, cod sau rol..."
                                    options={[
                                        ...managerLeaders.map(u => ({
                                            value: u.id,
                                            label: u.full_name,
                                            subLabel: u.role_name,
                                            avatar: u.avatar_path,
                                            group: 'Responsabili & Administratori',
                                        })),
                                        ...workerLeaders.map(u => ({
                                            value: u.id,
                                            label: u.full_name,
                                            subLabel: u.employee_code,
                                            avatar: u.avatar_path,
                                            group: 'Angajați / Muncitori',
                                        })),
                                    ]}
                                />
                            </div>

                            <div>
                                <label htmlFor="team-site-select" className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5">Șantier (Opțional)</label>
                                <SearchableSelect
                                    id="team-site-select"
                                    hideSearch={false}
                                    value={newSite}
                                    onChange={setNewSite}
                                    placeholder="Fără șantier alocat"
                                    emptyLabel="Fără șantier alocat"
                                    searchPlaceholder="Caută șantier..."
                                    options={[
                                        ...(editingTeamId && newSite && !sites.some(s => s.id === newSite)
                                            ? [{ value: newSite, label: editingSiteName || 'Șantier alocat', subLabel: 'Inactiv' }]
                                            : []),
                                        ...sites.map(s => ({
                                            value: s.id,
                                            label: s.name,
                                        })),
                                    ]}
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5">{t('teams.members')} ({newMembers.length})</label>
                                <div className="relative mb-2">
                                    <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" aria-hidden="true" />
                                    <input
                                        type="text" placeholder={t('teams.search_worker')} value={searchQ}
                                        onChange={e => setSearchQ(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2 bg-black/[0.04] dark:bg-white/[0.07] text-slate-900 dark:text-white border border-transparent focus:border-[var(--tenant-accent)] focus:bg-white dark:focus:bg-[#1c1c1e] rounded-full text-sm outline-none transition-all"
                                    />
                                </div>
                                <div className="border border-black/[0.1] dark:border-white/[0.12] rounded-2xl max-h-60 overflow-y-auto divide-y divide-black/[0.06] dark:divide-white/[0.08] bg-black/[0.02] dark:bg-white/[0.02]">
                                    {users.filter(u => ['WORKER', 'SUBCONTRACTOR', 'TEAM_LEAD'].includes(u.role_code)).map(u => {
                                        if (searchQ) {
                                            const q = searchQ.toLowerCase()
                                            const matchesName = (u.full_name || '').toLowerCase().includes(q)
                                            const matchesCode = (u.employee_code || '').toLowerCase().includes(q)
                                            if (!matchesName && !matchesCode) return null
                                        }
                                        const isSel = newMembers.includes(u.id)
                                        return (
                                            <label key={u.id} className={`flex items-center gap-3 p-3 cursor-pointer hover:bg-[var(--ui-row-hover)] transition-colors ${isSel ? 'bg-[var(--ui-row-hover)]' : ''}`}>
                                                <input type="checkbox" checked={isSel} onChange={e => {
                                                    if (e.target.checked) setNewMembers(prev => [...prev, u.id])
                                                    else setNewMembers(prev => prev.filter(id => id !== u.id))
                                                }} className="hidden" />
                                                <div
                                                    style={isSel ? { backgroundColor: 'var(--tenant-accent)', borderColor: 'var(--tenant-accent)', color: 'var(--tenant-accent-fg)' } : undefined}
                                                    className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 ${isSel ? '' : 'border-slate-300 dark:border-white/25 bg-white dark:bg-white/10'}`}
                                                >
                                                    {isSel && <Check className="w-3.5 h-3.5" />}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{u.full_name}</p>
                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{u.role_name} • {u.employee_code}</p>
                                                </div>
                                            </label>
                                        )
                                    })}
                                </div>
                            </div>
                        </div>

                        {formError && (
                            <div className="mt-4 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300 text-sm font-medium">
                                {formError}
                            </div>
                        )}

                        <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
                            <button type="button" onClick={() => setShowModal(false)} className="ui-btn-secondary px-5 py-2.5 min-h-[44px] text-sm">
                                {t('common.cancel')}
                            </button>
                            <button type="button" onClick={handleSave} disabled={saving} className="ui-btn-primary px-6 py-2.5 min-h-[44px] rounded-xl disabled:opacity-50 text-sm">
                                {saving ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : (editingTeamId ? 'Salvează' : t('teams.create'))}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
