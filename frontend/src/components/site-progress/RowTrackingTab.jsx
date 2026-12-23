import { useState, useEffect, useMemo } from 'react'
import { Plus, Save, Search, Trash2 } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'

const STATUS_CYCLE = ['not_started', 'in_progress', 'done']
const STATUS_META = {
    not_started: { label: 'Neînceput', cls: 'bg-black/[0.05] dark:bg-white/[0.07] text-[var(--ui-label-secondary)]' },
    in_progress: { label: 'În lucru', cls: 'bg-amber-500/14 text-amber-700 dark:text-amber-400' },
    done: { label: 'Finalizat', cls: 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-400' },
}

export default function RowTrackingTab({ config }) {
    const showToast = useUIStore((s) => s.showToast)
    const [rowTracking, setRowTracking] = useState({ columns: [], fields: [] })
    const [activeFieldId, setActiveFieldId] = useState(null)
    const [search, setSearch] = useState('')
    const [newColName, setNewColName] = useState('')
    const [loading, setLoading] = useState(false)
    const [saving, setSaving] = useState(false)

    const loadRows = async () => {
        if (!config?.id) return
        setLoading(true)
        try {
            const res = await api.get('/admin/site-progress/rows', { params: { config_id: config.id } })
            const rt = res.data?.row_tracking || { columns: [], fields: [] }
            setRowTracking(rt)
            setActiveFieldId(rt.fields?.[0]?.id || null)
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la încărcarea evidenței pe rânduri', 'error')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadRows()
    }, [config?.id])

    const fields = rowTracking.fields || []
    const columns = rowTracking.columns || []
    const currentField = useMemo(
        () => fields.find((f) => f.id === activeFieldId) || fields[0] || null,
        [fields, activeFieldId]
    )

    const filteredRows = useMemo(() => {
        if (!currentField) return []
        const q = search.trim().toLowerCase()
        return (currentField.rows || []).filter((r) => !q || (r.name || '').toLowerCase().includes(q))
    }, [currentField, search])

    const updateRowProp = (rowId, prop, value) => {
        if (!currentField) return
        setRowTracking((prev) => ({
            ...prev,
            fields: (prev.fields || []).map((f) =>
                f.id !== currentField.id
                    ? f
                    : {
                        ...f,
                        rows: (f.rows || []).map((r) => (r.id === rowId ? { ...r, [prop]: value } : r)),
                    }
            ),
        }))
    }

    const cycleCellStatus = (rowId, colId) => {
        if (!currentField) return
        setRowTracking((prev) => ({
            ...prev,
            fields: (prev.fields || []).map((f) =>
                f.id !== currentField.id
                    ? f
                    : {
                        ...f,
                        rows: (f.rows || []).map((r) => {
                            if (r.id !== rowId) return r
                            const cur = r.categoryStatus?.[colId] || 'not_started'
                            const nextStatus = STATUS_CYCLE[(STATUS_CYCLE.indexOf(cur) + 1) % STATUS_CYCLE.length]
                            return {
                                ...r,
                                categoryStatus: { ...(r.categoryStatus || {}), [colId]: nextStatus },
                            }
                        }),
                    }
            ),
        }))
    }

    const updateCellCustomVal = (rowId, colId, val) => {
        if (!currentField) return
        setRowTracking((prev) => ({
            ...prev,
            fields: (prev.fields || []).map((f) =>
                f.id !== currentField.id
                    ? f
                    : {
                        ...f,
                        rows: (f.rows || []).map((r) => {
                            if (r.id !== rowId) return r
                            return {
                                ...r,
                                custom: { ...(r.custom || {}), [colId]: val === '' ? 0 : Number(val) },
                            }
                        }),
                    }
            ),
        }))
    }

    const addField = () => {
        const idx = fields.length + 1
        const newId = `field_${Date.now()}`
        setRowTracking((prev) => ({
            ...prev,
            fields: [...(prev.fields || []), { id: newId, name: `Câmpul ${idx}`, rows: [] }],
        }))
        setActiveFieldId(newId)
    }

    const addColumn = () => {
        const clean = newColName.trim()
        if (!clean) return
        const colId = `custom_${Date.now()}`
        setRowTracking((prev) => ({
            ...prev,
            columns: [...(prev.columns || []), { id: colId, name: clean }],
        }))
        setNewColName('')
    }

    const addRow = () => {
        if (!currentField) return
        const idx = (currentField.rows || []).length + 1
        const newRow = {
            id: `row_${Date.now()}`,
            name: `Rândul ${idx}`,
            plannedLegs: 0,
            mountedLegs: 0,
            cProfiles: 0,
            zProfiles: 0,
            modules: 0,
            custom: {},
            categoryStatus: {},
        }
        setRowTracking((prev) => ({
            ...prev,
            fields: (prev.fields || []).map((f) =>
                f.id === currentField.id ? { ...f, rows: [...(f.rows || []), newRow] } : f
            ),
        }))
    }

    const deleteRow = (rowId) => {
        if (!currentField) return
        setRowTracking((prev) => ({
            ...prev,
            fields: (prev.fields || []).map((f) =>
                f.id === currentField.id ? { ...f, rows: (f.rows || []).filter((r) => r.id !== rowId) } : f
            ),
        }))
    }

    const handleSave = async () => {
        if (!config?.id) return
        setSaving(true)
        try {
            await api.put('/admin/site-progress/rows', {
                config_id: config.id,
                row_tracking_json: rowTracking,
            })
            showToast('Evidența pe rânduri a fost salvată', 'success')
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvare', 'error')
        } finally {
            setSaving(false)
        }
    }

    if (loading) {
        return <div className="ui-card p-8 text-center text-sm text-[var(--ui-label-secondary)]">Se încarcă rândurile...</div>
    }

    return (
        <div className="space-y-4">
            {/* Controls Header */}
            <div className="ui-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {fields.map((f) => (
                            <button
                                key={f.id}
                                type="button"
                                onClick={() => setActiveFieldId(f.id)}
                                className={currentField?.id === f.id ? 'ui-btn-primary !h-8 !px-3.5 text-xs' : 'ui-btn-secondary !h-8 !px-3.5 text-xs'}
                            >
                                {f.name} ({f.rows?.length || 0})
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={addField}
                            className="ui-btn-secondary !h-8 !px-3 text-xs font-medium"
                        >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            Câmp
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 text-[var(--ui-label-tertiary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Caută rând..."
                                aria-label="Caută rând"
                                className="h-9 pl-8 pr-3.5 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs text-[var(--ui-label)] outline-none"
                            />
                        </div>
                        {currentField && (
                            <button
                                type="button"
                                onClick={addRow}
                                className="ui-btn-secondary !h-9 text-xs font-medium"
                            >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                Rând nou
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={saving}
                            className="ui-btn-primary !h-9 text-xs font-semibold disabled:opacity-60"
                        >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            {saving ? 'Se salvează...' : 'Salvează'}
                        </button>
                    </div>
                </div>

                {/* Quick Field Rename + Add Custom Column */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ui-separator)]">
                    {currentField && (
                        <div className="flex items-center gap-2">
                            <label htmlFor="rt-field-name" className="text-[11px] font-medium text-[var(--ui-label-secondary)]">Nume câmp:</label>
                            <input
                                id="rt-field-name"
                                type="text"
                                value={currentField.name}
                                onChange={(e) =>
                                    setRowTracking((prev) => ({
                                        ...prev,
                                        fields: prev.fields.map((f) =>
                                            f.id === currentField.id ? { ...f, name: e.target.value } : f
                                        ),
                                    }))
                                }
                                className="h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs font-semibold text-[var(--ui-label)] outline-none"
                            />
                        </div>
                    )}

                    <div className="flex items-center gap-2 ml-auto">
                        <input
                            type="text"
                            value={newColName}
                            onChange={(e) => setNewColName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addColumn() } }}
                            placeholder="Coloană nouă (ex. Torquing)"
                            aria-label="Nume coloană nouă"
                            className="h-8 px-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs text-[var(--ui-label)] outline-none"
                        />
                        <button
                            type="button"
                            onClick={addColumn}
                            disabled={!newColName.trim()}
                            className="ui-btn-secondary !h-8 !px-3 text-xs font-medium disabled:opacity-50"
                        >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            Coloană
                        </button>
                    </div>
                </div>
            </div>

            {/* Rows Table */}
            <div className="ui-card overflow-hidden">
                {!currentField ? (
                    <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">
                        Acest șantier nu are încă câmpuri definite pentru evidența pe rânduri. Apasă „+ Câmp” pentru a crea.
                    </div>
                ) : (
                    <div className="overflow-x-auto" tabIndex={0}>
                        <table className="apple-table w-full text-left border-collapse">
                            <thead>
                                <tr>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] sticky left-0 bg-[var(--ui-surface)] z-10">Rând</th>
                                    <th scope="col" className="px-2 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right whitespace-nowrap">Plan Legs</th>
                                    <th scope="col" className="px-2 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right whitespace-nowrap">Mont Legs</th>
                                    <th scope="col" className="px-2 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right whitespace-nowrap">C Prof.</th>
                                    <th scope="col" className="px-2 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right whitespace-nowrap">Z Prof.</th>
                                    <th scope="col" className="px-2 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right whitespace-nowrap">Module</th>
                                    {columns.map((col) => (
                                        <th key={col.id} scope="col" className="px-3 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-center whitespace-nowrap">
                                            {col.name}
                                        </th>
                                    ))}
                                    <th scope="col" className="px-2 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Șterge</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredRows.map((row) => (
                                    <tr key={row.id}>
                                        <td className="px-3 py-1.5 sticky left-0 bg-[var(--ui-surface)] border-r border-[var(--ui-separator)] whitespace-nowrap">
                                            <input
                                                type="text"
                                                aria-label="Nume rând"
                                                value={row.name || ''}
                                                onChange={(e) => updateRowProp(row.id, 'name', e.target.value)}
                                                className="w-24 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--ui-separator)] focus:border-[var(--tenant-accent)] bg-transparent text-[16px] sm:text-xs font-semibold text-[var(--ui-label)]"
                                            />
                                        </td>
                                        {['plannedLegs', 'mountedLegs', 'cProfiles', 'zProfiles', 'modules'].map((prop) => (
                                            <td key={prop} className="px-1.5 py-1.5 text-right">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    aria-label={`${row.name} ${prop}`}
                                                    value={row[prop] ?? 0}
                                                    onChange={(e) => updateRowProp(row.id, prop, Number(e.target.value || 0))}
                                                    className="w-14 px-1.5 py-0.5 rounded border border-[var(--ui-separator)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs text-right tabular-nums text-[var(--ui-label)]"
                                                />
                                            </td>
                                        ))}
                                        {columns.map((col) => {
                                            const st = row.categoryStatus?.[col.id] || 'not_started'
                                            const meta = STATUS_META[st] || STATUS_META.not_started
                                            const val = row.custom?.[col.id] ?? 0
                                            return (
                                                <td key={`${row.id}-${col.id}`} className="px-2 py-1.5 text-center whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1">
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            aria-label={`${row.name} ${col.name} cantitate`}
                                                            value={val}
                                                            onChange={(e) => updateCellCustomVal(row.id, col.id, e.target.value)}
                                                            className="w-12 px-1 py-0.5 rounded border border-[var(--ui-separator)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs text-center tabular-nums text-[var(--ui-label)]"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => cycleCellStatus(row.id, col.id)}
                                                            title="Click pentru a schimba statusul (Neînceput → În lucru → Finalizat)"
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${meta.cls}`}
                                                        >
                                                            {meta.label}
                                                        </button>
                                                    </div>
                                                </td>
                                            )
                                        })}
                                        <td className="px-2 py-1.5 text-right">
                                            <button
                                                type="button"
                                                aria-label={`Șterge ${row.name}`}
                                                onClick={() => deleteRow(row.id)}
                                                className="w-8 h-8 rounded-full inline-flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    )
}
