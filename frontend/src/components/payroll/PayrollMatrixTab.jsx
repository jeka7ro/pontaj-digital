import { useState, useMemo, useEffect, useRef } from 'react'
import { Check, Search, Zap, Clock, Car, Users, RefreshCw } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import { getMatrixCellBadge, formatMoney, getInitials, PAYMENT_STATUS_META } from './PayrollHelpers'
import SearchableSelect from '../SearchableSelect'

const QUICK_VALUES = ['5', '8', '10', 'CO', 'CM', 'ABS', 'P', 'A']

export default function PayrollMatrixTab({
    month,
    mode, // 'matrix' | 'tesa' | 'rapid'
    payrollData,
    confidential,
    onRefreshPayroll,
    onSyncTimesheets,
    onExportPayslips,
}) {
    const showToast = useUIStore((s) => s.showToast)
    const [matrix, setMatrix] = useState(null)
    const [loading, setLoading] = useState(false)
    const [selectedSite, setSelectedSite] = useState(mode === 'tesa' ? 'TESA - Birou' : '')
    const [subLayer, setSubLayer] = useState('work') // 'work' | 'driving'
    const [search, setSearch] = useState('')
    const reqIdRef = useRef(0)

    // Inline cell editor
    const [editingCell, setEditingCell] = useState(null) // { profile_id, full_name, day, val }
    const [cellInput, setCellInput] = useState('')

    // Hybrid GPS overwrite toggle + Excel range selection (drag / Shift+click / Ctrl+C / Ctrl+V)
    const [overwriteManual, setOverwriteManual] = useState(false)
    const [selRange, setSelRange] = useState(null) // { r0, d0, r1, d1 } (rowIdx 0-based, day 1..31)
    const [isDragging, setIsDragging] = useState(false)
    const [rangeFillVal, setRangeFillVal] = useState('')
    const tableRef = useRef(null)
    const dragMovedRef = useRef(false)

    // Rapid Pontaj state
    const [rapidDay, setRapidDay] = useState(() => new Date().getDate())
    const [rapidValue, setRapidValue] = useState('8')
    const [selectedIds, setSelectedIds] = useState([])
    const [applying, setApplying] = useState(false)

    const fetchMatrix = async (siteOverride, modeOverride = mode, signal = undefined) => {
        const myReq = ++reqIdRef.current
        setLoading(true)
        try {
            const siteParam = modeOverride === 'tesa' ? 'TESA - Birou' : (siteOverride ?? selectedSite)
            const res = await api.get('/admin/payroll/matrix', {
                signal,
                params: {
                    month,
                    site_name: siteParam || undefined,
                    category: modeOverride === 'tesa' ? 'tesa' : undefined,
                },
            })
            if (reqIdRef.current !== myReq) return
            setMatrix(res.data)
            if (!siteOverride && !selectedSite && res.data.selected_site) {
                setSelectedSite(res.data.selected_site)
            }
        } catch (err) {
            if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || reqIdRef.current !== myReq) return
            showToast(err.response?.data?.detail || 'Eroare la încărcarea matricei', 'error')
        } finally {
            if (reqIdRef.current === myReq) setLoading(false)
        }
    }

    useEffect(() => {
        const controller = new AbortController()
        const defaultSite = mode === 'tesa' ? 'TESA - Birou' : (selectedSite === 'TESA - Birou' ? '' : selectedSite)
        if (mode === 'tesa') setSelectedSite('TESA - Birou')
        else if (selectedSite === 'TESA - Birou') setSelectedSite('')
        setMatrix(null)
        fetchMatrix(defaultSite, mode, controller.signal)
        return () => controller.abort()
    }, [month, mode])

    useEffect(() => {
        setSelectedIds([])
        setSelRange(null)
    }, [month, mode, selectedSite, rapidDay])

    useEffect(() => {
        const stopDrag = () => setIsDragging(false)
        window.addEventListener('mouseup', stopDrag)
        return () => window.removeEventListener('mouseup', stopDrag)
    }, [])

    const rows = useMemo(() => {
        const list = matrix?.rows || []
        const q = search.trim().toLowerCase()
        return q ? list.filter((r) => r.full_name.toLowerCase().includes(q)) : list
    }, [matrix, search])

    const daysArray = useMemo(() => {
        const total = matrix?.days_in_month || 30
        return Array.from({ length: total }, (_, i) => i + 1)
    }, [matrix])

    const normRange = useMemo(() => {
        if (!selRange) return null
        return {
            rMin: Math.min(selRange.r0, selRange.r1),
            rMax: Math.max(selRange.r0, selRange.r1),
            dMin: Math.min(selRange.d0, selRange.d1),
            dMax: Math.max(selRange.d0, selRange.d1),
        }
    }, [selRange])

    const selectedCellCount = normRange
        ? (normRange.rMax - normRange.rMin + 1) * (normRange.dMax - normRange.dMin + 1)
        : 0

    const applyPasteCells = async (cells) => {
        if (!cells.length || isLocked) return
        setApplying(true)
        try {
            const res = await api.post('/admin/payroll/matrix/paste', {
                month,
                site_name: matrix?.selected_site || selectedSite || 'General',
                layer: subLayer,
                cells,
            })
            showToast(`Actualizat ${res.data.updated} celule manual`, 'success')
            await fetchMatrix(matrix?.selected_site)
            onRefreshPayroll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la aplicarea selecției', 'error')
        } finally {
            setApplying(false)
        }
    }

    const handleTableKeyDown = async (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c' && normRange) {
            e.preventDefault()
            const lines = []
            for (let ri = normRange.rMin; ri <= normRange.rMax; ri++) {
                const row = rows[ri]
                if (!row) continue
                const vals = []
                for (let di = normRange.dMin; di <= normRange.dMax; di++) {
                    const c = row.days?.[String(di)]
                    vals.push(subLayer === 'driving' ? String(Math.round(c?.driving_minutes || 0)) : (c?.work_value || ''))
                }
                lines.push(vals.join('\t'))
            }
            const tsv = lines.join('\n')
            try {
                await navigator.clipboard.writeText(tsv)
                showToast(`Copiat ${selectedCellCount} celule (Ctrl+C)`, 'info')
            } catch {
                // ignore clipboard permission blocks
            }
        } else if (e.key === 'Escape') {
            setSelRange(null)
            setEditingCell(null)
        }
    }

    const handleTablePaste = async (e) => {
        if (isLocked || !normRange || editingCell) return
        const text = e.clipboardData?.getData('text/plain')
        if (text == null) return
        e.preventDefault()

        const grid = text.replace(/\r/g, '').split('\n').filter((line, idx, arr) => idx < arr.length - 1 || line !== '').map((line) => line.split('\t'))
        if (grid.length === 0) return

        const cells = []
        if (grid.length === 1 && grid[0].length === 1) {
            // Single value fills all selected cells (Excel-style)
            const singleVal = grid[0][0].trim()
            for (let ri = normRange.rMin; ri <= normRange.rMax; ri++) {
                const row = rows[ri]
                if (!row) continue
                for (let di = normRange.dMin; di <= normRange.dMax; di++) {
                    cells.push({ profile_id: row.profile_id, day: di, value: singleVal })
                }
            }
        } else {
            // Multi-row/col TSV starting at top-left (rMin, dMin)
            for (let rOff = 0; rOff < grid.length; rOff++) {
                const row = rows[normRange.rMin + rOff]
                if (!row) continue
                for (let cOff = 0; cOff < grid[rOff].length; cOff++) {
                    const dayNum = normRange.dMin + cOff
                    if (dayNum > (matrix?.days_in_month || 31)) continue
                    cells.push({ profile_id: row.profile_id, day: dayNum, value: grid[rOff][cOff].trim() })
                }
            }
        }
        await applyPasteCells(cells)
    }

    const handleApplyRangeFill = async () => {
        if (!normRange || !rangeFillVal.trim()) return
        const cells = []
        for (let ri = normRange.rMin; ri <= normRange.rMax; ri++) {
            const row = rows[ri]
            if (!row) continue
            for (let di = normRange.dMin; di <= normRange.dMax; di++) {
                cells.push({ profile_id: row.profile_id, day: di, value: rangeFillVal.trim() })
            }
        }
        await applyPasteCells(cells)
        setRangeFillVal('')
    }

    const handleSaveCell = async () => {
        if (!editingCell) return
        try {
            await api.put('/admin/payroll/matrix/cell', {
                profile_id: editingCell.profile_id,
                month,
                day: editingCell.day,
                site_name: matrix?.selected_site || selectedSite,
                work_value: subLayer === 'work' ? cellInput : undefined,
                driving_minutes: subLayer === 'driving' ? Number(cellInput || 0) : undefined,
            })
            setEditingCell(null)
            await fetchMatrix(matrix?.selected_site)
            onRefreshPayroll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Nu s-a putut salva celula', 'error')
        }
    }

    const handleBulkApply = async () => {
        if (selectedIds.length === 0 || !rapidValue.trim()) return
        setApplying(true)
        try {
            await api.post('/admin/payroll/matrix/bulk', {
                month,
                day: Number(rapidDay),
                site_name: matrix?.selected_site || selectedSite || 'General',
                profile_ids: selectedIds,
                work_value: rapidValue.trim(),
            })
            showToast(`Aplicat "${rapidValue}" pentru ${selectedIds.length} angajați`, 'success')
            setSelectedIds([])
            await fetchMatrix(matrix?.selected_site)
            onRefreshPayroll()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la aplicarea pontajului rapid', 'error')
        } finally {
            setApplying(false)
        }
    }

    const toggleAll = () => {
        if (selectedIds.length === rows.length) setSelectedIds([])
        else setSelectedIds(rows.map((r) => r.profile_id))
    }

    const toggleOne = (id) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
    }

    // TESA salary summary from payrollData
    const tesaSalaryRows = useMemo(() => {
        return (payrollData?.rows || []).filter((r) => r.category === 'tesa')
    }, [payrollData])

    const isLocked = Boolean(matrix?.is_locked)

    if (mode === 'rapid') {
        return (
            <div className="space-y-5">
                <div className="ui-card p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-bold text-[var(--ui-label)] flex items-center gap-2">
                                <Zap className="w-5 h-5 tenant-text" aria-hidden="true" />
                                Pontaj rapid pe zi
                            </h2>
                            <p className="text-xs text-[var(--ui-label-secondary)] mt-0.5">
                                Alege ziua și șantierul, bifează oamenii și aplică aceeași valoare tuturor.
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Ziua din {month}</label>
                            <SearchableSelect
                                value={String(rapidDay)}
                                onChange={(val) => setRapidDay(Number(val))}
                                showEmptyOption={false}
                                searchPlaceholder="Caută zi..."
                                options={daysArray.map((d) => ({ value: String(d), label: `Ziua ${d}` }))}
                                triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold tabular-nums"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Șantier / Grup</label>
                            <SearchableSelect
                                value={matrix?.selected_site || selectedSite}
                                onChange={(val) => {
                                    setSelectedSite(val)
                                    fetchMatrix(val)
                                }}
                                showEmptyOption={false}
                                searchPlaceholder="Caută șantier..."
                                options={(matrix?.site_options || []).map((opt) => ({ value: opt.name, label: opt.name }))}
                                triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Valoare</label>
                            <input
                                type="text"
                                value={rapidValue}
                                onChange={(e) => setRapidValue(e.target.value)}
                                placeholder="ex. 8 / 10 / CO / ABS"
                                className="w-full h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm outline-none"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        {QUICK_VALUES.map((qv) => (
                            <button
                                key={qv}
                                type="button"
                                onClick={() => setRapidValue(qv)}
                                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${rapidValue === qv ? 'tenant-soft tenant-text border-[var(--tenant-accent)]' : 'border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[var(--ui-label-secondary)]'}`}
                            >
                                {isNaN(Number(qv)) ? qv : `${qv}h`}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="ui-card overflow-hidden">
                    <div className="p-4 border-b border-[var(--ui-separator)] flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
                                <input type="checkbox" checked={rows.length > 0 && selectedIds.length === rows.length} onChange={toggleAll} className="rounded" />
                                Selectează toți ({rows.length})
                            </label>
                            <div className="relative w-56">
                                <Search className="w-3.5 h-3.5 text-[var(--ui-label-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filtrează nume..." className="w-full h-9 pl-8 pr-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-xs outline-none" />
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[var(--ui-surface-subtle)] tabular-nums">
                                {selectedIds.length} selectați
                            </span>
                            <button
                                type="button"
                                disabled={selectedIds.length === 0 || applying || isLocked}
                                onClick={handleBulkApply}
                                className="ui-btn-primary disabled:opacity-50"
                            >
                                <Check className="w-4 h-4" aria-hidden="true" />
                                Aplică selecției
                            </button>
                        </div>
                    </div>

                    <div className="divide-y divide-[var(--ui-separator)] max-h-[520px] overflow-y-auto">
                        {rows.map((r) => {
                            const dayVal = r.days?.[String(rapidDay)]?.work_value || '—'
                            const checked = selectedIds.includes(r.profile_id)
                            return (
                                <label key={r.profile_id} className={`flex items-center justify-between px-4 py-2.5 cursor-pointer transition-colors hover:bg-[var(--ui-row-hover)] ${checked ? 'tenant-soft' : ''}`}>
                                    <div className="flex items-center gap-3 min-w-0">
                                        <input type="checkbox" checked={checked} onChange={() => toggleOne(r.profile_id)} className="rounded shrink-0" />
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-[var(--ui-label)] truncate">{r.full_name}</p>
                                            <p className="text-[11px] text-[var(--ui-label-tertiary)]">
                                                {matrix?.selected_site} · ziua {rapidDay}
                                            </p>
                                        </div>
                                    </div>
                                    <span className={`px-2.5 py-0.5 rounded-full text-xs tabular-nums ${getMatrixCellBadge(dayVal === '—' ? '' : dayVal)}`}>
                                        {dayVal}
                                    </span>
                                </label>
                            )
                        })}
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-5">
            {/* Matrix Header & Toolbar */}
            <div className="ui-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                    {mode !== 'tesa' && (
                        <SearchableSelect
                            value={matrix?.selected_site || selectedSite}
                            onChange={(val) => {
                                setSelectedSite(val)
                                fetchMatrix(val)
                            }}
                            showEmptyOption={false}
                            autoWidth={true}
                            searchPlaceholder="Caută șantier..."
                            options={(matrix?.site_options || []).map((opt) => ({ value: opt.name, label: opt.name }))}
                            triggerClassName="min-w-[180px] !bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                        />
                    )}

                    {mode !== 'tesa' && (
                        <div className="ui-segmented">
                            <button type="button" onClick={() => setSubLayer('work')} className={`ui-segment ${subLayer === 'work' ? 'ui-segment-active' : ''}`}>
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                Ore lucru
                            </button>
                            <button type="button" onClick={() => setSubLayer('driving')} className={`ui-segment ${subLayer === 'driving' ? 'ui-segment-active' : ''}`}>
                                <Car className="w-3.5 h-3.5" aria-hidden="true" />
                                Minute condus
                            </button>
                        </div>
                    )}

                    <div className="relative w-52">
                        <Search className="w-3.5 h-3.5 text-[var(--ui-label-tertiary)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Caută în tabel..."
                            className="w-full h-10 pl-8 pr-3 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-xs outline-none"
                        />
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">P Prezent</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold">CO Concediu</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">A Alt șantier</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-700 dark:text-orange-300 font-semibold">CM Medical</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold">ABS Absență</span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium" title="Celule preluate automat din check-in GPS">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" /> GPS
                    </span>

                    <label className="inline-flex items-center gap-1.5 ml-1 cursor-pointer text-[var(--ui-label-secondary)] select-none">
                        <input
                            type="checkbox"
                            checked={overwriteManual}
                            onChange={(e) => setOverwriteManual(e.target.checked)}
                            className="rounded"
                        />
                        Suprascrie manual
                    </label>

                    <button
                        type="button"
                        disabled={isLocked || loading}
                        onClick={async () => {
                            await onSyncTimesheets(overwriteManual)
                            await fetchMatrix(matrix?.selected_site)
                        }}
                        className="ui-btn-secondary !h-8 text-xs ml-1 disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                        Preia ore din Pontaj GPS
                    </button>
                </div>
            </div>

            {/* Hybrid & Excel Multi-Cell Bar */}
            {selectedCellCount > 1 && !isLocked && (
                <div className="ui-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border border-[var(--tenant-accent)]/35">
                    <span className="text-xs font-semibold text-[var(--ui-label)] tabular-nums">
                        {selectedCellCount} celule selectate · folosește <kbd className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 text-[10px]">Ctrl+C</kbd> / <kbd className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 text-[10px]">Ctrl+V</kbd> sau aplică direct:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            type="text"
                            value={rangeFillVal}
                            onChange={(e) => setRangeFillVal(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleApplyRangeFill() }}
                            placeholder="ex. 8 / CO / ABS"
                            aria-label="Valoare de aplicat selecției"
                            className="w-32 h-8 px-3.5 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-xs outline-none"
                        />
                        <button type="button" onClick={handleApplyRangeFill} disabled={applying || !rangeFillVal.trim()} className="ui-btn-primary !h-8 text-xs disabled:opacity-50">
                            Aplică selecției
                        </button>
                        <button type="button" onClick={() => setSelRange(null)} className="ui-btn-secondary !h-8 text-xs">
                            Deselectează
                        </button>
                    </div>
                </div>
            )}

            {/* Matrix 1..31 Table */}
            <div
                ref={tableRef}
                tabIndex={0}
                onKeyDown={handleTableKeyDown}
                onPaste={handleTablePaste}
                className="ui-card overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[var(--tenant-accent)]"
            >
                <div className="overflow-x-auto select-none">
                    <table className="apple-table w-full text-xs text-center border-collapse">
                        <thead>
                            <tr>
                                <th className="sticky left-0 z-20 px-4 py-2.5 text-left min-w-[200px] bg-[var(--ui-surface)] border-r border-[var(--ui-separator)]">
                                    Angajat ({rows.length})
                                </th>
                                {daysArray.map((d) => (
                                    <th key={d} className="px-1.5 py-2.5 min-w-[38px] tabular-nums">{d}</th>
                                ))}
                                <th className="px-3 py-2.5 text-right min-w-[76px] border-l border-[var(--ui-separator)]">Total</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ui-separator)]">
                            {rows.map((r, rIdx) => (
                                <tr key={r.profile_id}>
                                    <td className="sticky left-0 z-10 px-4 py-2 text-left font-medium text-[var(--ui-label)] bg-[var(--ui-surface)] border-r border-[var(--ui-separator)] truncate max-w-[220px]">
                                        {r.full_name}
                                    </td>
                                    {daysArray.map((d) => {
                                        const cell = r.days?.[String(d)]
                                        const rawVal = subLayer === 'driving'
                                            ? (cell?.driving_minutes ? `${Math.round(cell.driving_minutes)}m` : '')
                                            : (cell?.work_value || '')
                                        const isGps = cell?.source === 'gps' && Boolean(rawVal)
                                        const inSel = normRange && rIdx >= normRange.rMin && rIdx <= normRange.rMax && d >= normRange.dMin && d <= normRange.dMax
                                        return (
                                            <td key={d} className="p-0.5">
                                                <button
                                                    type="button"
                                                    disabled={isLocked}
                                                    onMouseDown={(e) => {
                                                        if (isLocked) return
                                                        dragMovedRef.current = false
                                                        if (e.shiftKey && selRange) {
                                                            setSelRange((prev) => ({ ...prev, r1: rIdx, d1: d }))
                                                        } else {
                                                            setSelRange({ r0: rIdx, d0: d, r1: rIdx, d1: d })
                                                            setIsDragging(true)
                                                        }
                                                    }}
                                                    onMouseEnter={() => {
                                                        if (isDragging) {
                                                            dragMovedRef.current = true
                                                            setSelRange((prev) => (prev ? { ...prev, r1: rIdx, d1: d } : prev))
                                                        }
                                                    }}
                                                    onClick={() => {
                                                        if (dragMovedRef.current || (normRange && selectedCellCount > 1)) return
                                                        setEditingCell({ profile_id: r.profile_id, full_name: r.full_name, day: d })
                                                        setCellInput(subLayer === 'driving' ? String(cell?.driving_minutes || 0) : (cell?.work_value || ''))
                                                    }}
                                                    title={isGps ? 'Preluat din Pontaj GPS' : 'Introdus manual / import'}
                                                    className={`relative w-full h-7 rounded-md text-[11px] tabular-nums transition-opacity hover:opacity-85 ${getMatrixCellBadge(subLayer === 'driving' ? '' : rawVal)} ${inSel ? 'ring-2 ring-[var(--tenant-accent)] z-10' : ''}`}
                                                >
                                                    {rawVal || '·'}
                                                    {isGps && (
                                                        <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                                                    )}
                                                </button>
                                            </td>
                                        )
                                    })}
                                    <td className="px-3 py-2 text-right font-bold tabular-nums border-l border-[var(--ui-separator)] tenant-text">
                                        {mode === 'tesa'
                                            ? `${r.present_days} P`
                                            : subLayer === 'driving'
                                                ? `${Math.round(r.total_driving_minutes)}m`
                                                : `${r.total_hours} h`}
                                    </td>
                                </tr>
                            ))}
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={daysArray.length + 2} className="px-6 py-8 text-center text-[var(--ui-label-tertiary)]">
                                        Nicio înregistrare în matrice pentru șantierul selectat.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* TESA Salary Table (when in TESA mode) */}
            {mode === 'tesa' && (
                <div className="ui-card overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--ui-separator)] flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-base font-bold text-[var(--ui-label)] flex items-center gap-2">
                                <Users className="w-4 h-4 tenant-text" aria-hidden="true" />
                                Situație salarială TESA · Birou ({tesaSalaryRows.length})
                            </h3>
                            <p className="text-xs text-[var(--ui-label-secondary)]">
                                Salarii fixe lunare — prezența zilnică nu reduce salariul fix.
                            </p>
                        </div>
                        <button type="button" onClick={() => onExportPayslips(null)} className="ui-btn-primary">
                            Generează fluturașe PDF
                        </button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="apple-table w-full text-sm text-left">
                            <thead>
                                <tr className="text-[11px] font-bold uppercase tracking-wider">
                                    <th className="px-4 py-3">Angajat TESA</th>
                                    <th className="px-3 py-3 text-right">Salariu fix</th>
                                    <th className="px-3 py-3 text-right">Bonus</th>
                                    <th className="px-3 py-3 text-right">Avansuri</th>
                                    <th className="px-3 py-3 text-right">Rețineri</th>
                                    <th className="px-3 py-3 text-right">Lichidare</th>
                                    <th className="px-3 py-3 text-right">Rest de plată</th>
                                    <th className="px-3 py-3 text-center">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--ui-separator)]">
                                {tesaSalaryRows.map((r) => {
                                    const st = PAYMENT_STATUS_META[r.payment_status] || PAYMENT_STATUS_META.de_calculat
                                    return (
                                        <tr key={r.profile_id}>
                                            <td className="px-4 py-3">
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-8 h-8 rounded-full tenant-soft tenant-text text-xs font-bold flex items-center justify-center">
                                                        {getInitials(r.full_name)}
                                                    </div>
                                                    <span className="font-semibold">{r.full_name}</span>
                                                </div>
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums font-medium">{formatMoney(r.monthly_salary, r.currency_symbol, confidential)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{formatMoney(r.bonus, r.currency_symbol, confidential)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-amber-600 dark:text-amber-400">-{formatMoney(r.advances, r.currency_symbol, confidential)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-rose-600 dark:text-rose-400">-{formatMoney(r.retentions, r.currency_symbol, confidential)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{formatMoney(r.lichidare, r.currency_symbol, confidential)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums font-bold">{formatMoney(r.rest_de_plata, r.currency_symbol, confidential)}</td>
                                            <td className="px-3 py-3 text-center">
                                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${st.cls}`}>{st.label}</span>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Inline Cell Modal */}
            {editingCell && (
                <div className="fixed inset-0 ui-sheet-backdrop z-50 flex items-center justify-center p-4 overscroll-contain" onClick={() => setEditingCell(null)}>
                    <div role="dialog" aria-modal="true" className="ui-sheet w-full max-w-sm p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
                        <div>
                            <h3 className="text-base font-bold text-[var(--ui-label)]">{editingCell.full_name}</h3>
                            <p className="text-xs text-[var(--ui-label-secondary)]">
                                {month}-{String(editingCell.day).padStart(2, '0')} · {matrix?.selected_site} ({subLayer === 'driving' ? 'Minute condus' : 'Ore / Cod'})
                            </p>
                        </div>
                        <input
                            type="text"
                            autoFocus
                            value={cellInput}
                            onChange={(e) => setCellInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleSaveCell() }}
                            placeholder={subLayer === 'driving' ? 'Minute (ex. 120)' : 'ex. 8, 10, CO, CM, ABS, P'}
                            className="w-full h-11 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums outline-none"
                        />
                        {subLayer === 'work' && (
                            <div className="flex flex-wrap gap-1.5">
                                {QUICK_VALUES.map((qv) => (
                                    <button key={qv} type="button" onClick={() => setCellInput(qv)} className="px-2.5 py-1 rounded-full text-xs font-semibold border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)]">
                                        {qv}
                                    </button>
                                ))}
                            </div>
                        )}
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setEditingCell(null)} className="ui-btn-secondary">Anulează</button>
                            <button type="button" onClick={handleSaveCell} className="ui-btn-primary">Salvează</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
