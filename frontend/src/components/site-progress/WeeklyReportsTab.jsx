import { Fragment, useState } from 'react'
import { CalendarDays, Download, Eye, FileText, Trash2, X } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import SearchableSelect from '../SearchableSelect'

function fmtRoDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '—'
    const [y, m, d] = iso.slice(0, 10).split('-')
    return `${d}.${m}.${y}`
}

export default function WeeklyReportsTab({ config, weeklies, loading, onRefresh, onDownloadPdf, onPreviewPdf }) {
    const showToast = useUIStore((s) => s.showToast)
    const showDialog = useUIStore((s) => s.showDialog)

    const [dateInWeek, setDateInWeek] = useState(new Date().toISOString().slice(0, 10))
    const [opening, setOpening] = useState(false)
    const [detail, setDetail] = useState(null)
    const [saving, setSaving] = useState(false)
    const [remarks, setRemarks] = useState({ status: 'final', problems: '', next_week_plan: '', comments: '' })

    const openOrCreateWeekly = async () => {
        if (!config?.id || !dateInWeek) return
        setOpening(true)
        try {
            const res = await api.post('/admin/site-progress/weekly-reports/open', {
                config_id: config.id,
                date_in_week: dateInWeek,
            })
            const d = res.data
            setDetail(d)
            setRemarks({
                status: d.status || 'final',
                problems: d.problems || '',
                next_week_plan: d.next_week_plan || '',
                comments: d.comments || '',
            })
            onRefresh()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la deschiderea raportului săptămânal', 'error')
        } finally {
            setOpening(false)
        }
    }

    const openExisting = async (id) => {
        setOpening(true)
        try {
            const res = await api.get(`/admin/site-progress/weekly-reports/${id}`)
            const d = res.data
            setDetail(d)
            setRemarks({
                status: d.status || 'final',
                problems: d.problems || '',
                next_week_plan: d.next_week_plan || '',
                comments: d.comments || '',
            })
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la încărcarea raportului', 'error')
        } finally {
            setOpening(false)
        }
    }

    const handleSaveRemarks = async (e) => {
        e.preventDefault()
        if (!detail?.id) return
        setSaving(true)
        try {
            await api.put(`/admin/site-progress/weekly-reports/${detail.id}`, remarks)
            showToast(`KW ${detail.week} / ${detail.year} salvat`, 'success')
            setDetail((p) => (p ? { ...p, ...remarks } : p))
            onRefresh()
        } catch (err) {
            showToast(err.response?.data?.detail || 'Eroare la salvare', 'error')
        } finally {
            setSaving(false)
        }
    }

    const handleDelete = (wk) => {
        showDialog({
            type: 'confirm',
            title: `Ștergi KW ${wk.week} / ${wk.year}?`,
            message: 'Raportul săptămânal va fi șters (Daily Reports asociate nu se șterg).',
            confirmText: 'Șterge',
            cancelText: 'Anulează',
            onConfirm: async () => {
                try {
                    await api.delete(`/admin/site-progress/weekly-reports/${wk.id}`)
                    if (detail?.id === wk.id) setDetail(null)
                    showToast('Weekly Report șters', 'success')
                    onRefresh()
                } catch (err) {
                    showToast(err.response?.data?.detail || 'Eroare la ștergere', 'error')
                }
            },
        })
    }

    return (
        <div className="space-y-5">
            {/* Create / Open Weekly Card */}
            <div className="ui-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-semibold text-[var(--ui-label)]">Raport nou / deschidere săptămână KW</h3>
                    <p className="text-xs text-[var(--ui-label-secondary)]">
                        Alege orice zi din săptămâna dorită; cantitățile și personalul se agregă automat din Daily Reports.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <input
                        type="date"
                        value={dateInWeek}
                        onChange={(e) => setDateInWeek(e.target.value)}
                        aria-label="Data din săptămână"
                        className="h-10 px-4 rounded-full border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm tabular-nums text-[var(--ui-label)] outline-none"
                    />
                    <button
                        type="button"
                        onClick={openOrCreateWeekly}
                        disabled={opening || !config?.id}
                        className="ui-btn-primary disabled:opacity-60"
                    >
                        <CalendarDays className="w-4 h-4" aria-hidden="true" />
                        {opening ? 'Se generează...' : 'Creează / deschide Weekly'}
                    </button>
                </div>
            </div>

            {/* Active Weekly Report Detail Inspector */}
            {detail && (
                <div className="ui-card p-5 space-y-5 border border-[var(--tenant-accent)]/30">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--ui-separator)]">
                        <div className="min-w-0">
                            <h3 className="text-base font-bold text-[var(--ui-label)]">
                                KW {detail.week} / {detail.year} · {detail.site_name}
                            </h3>
                            <p className="text-xs text-[var(--ui-label-secondary)] tabular-nums">
                                {fmtRoDate(detail.week_start)} – {fmtRoDate(detail.week_end)} • Daily Reports: {detail.daily_reports_count} • Medie personal: {detail.avg_manpower} • Man-days: {detail.man_days} • Progres: {Number(detail.pct_start || 0).toFixed(1)}% → {Number(detail.pct_end || 0).toFixed(1)}%
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => onPreviewPdf(`/admin/site-progress/weekly-reports/${detail.id}/pdf`, `Weekly_Report_${detail.site_name}_KW${detail.week}_${detail.year}.pdf`)}
                                aria-label="Previzualizează PDF"
                                className="ui-btn-secondary !h-9 !px-3.5 text-xs font-semibold"
                            >
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                Previzualizează
                            </button>
                            <button
                                type="button"
                                onClick={() => onDownloadPdf(`/admin/site-progress/weekly-reports/${detail.id}/pdf`, `Weekly_Report_${detail.site_name}_KW${detail.week}_${detail.year}.pdf`)}
                                className="ui-btn-secondary !h-9 !px-3.5 text-xs font-semibold"
                            >
                                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                PDF
                            </button>
                            <button
                                type="button"
                                onClick={() => setDetail(null)}
                                aria-label="Închide detalii Weekly Report"
                                className="ui-btn-secondary !w-9 !h-9 !p-0"
                            >
                                <X className="w-4 h-4" aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    {/* Daily Manpower Breakdown */}
                    {Object.keys(detail.daily_manpower || {}).length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(detail.daily_manpower).map(([dKey, cnt]) => (
                                <div key={dKey} className="ui-inset-card px-3 py-1.5 text-xs tabular-nums">
                                    <span className="text-[var(--ui-label-secondary)]">{fmtRoDate(dKey)}: </span>
                                    <strong className="text-[var(--ui-label)]">{cnt} oameni</strong>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Weekly Progress Matrix */}
                    <div className="overflow-x-auto border border-[var(--ui-separator)] rounded-2xl" tabIndex={0}>
                        <table className="apple-table w-full text-left border-collapse">
                            <thead>
                                <tr>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)]">Lucrare</th>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Planificat</th>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Anterior</th>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Săpt. curentă</th>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Total</th>
                                    <th scope="col" className="px-3.5 py-2.5 text-[11px] font-semibold uppercase text-[var(--ui-label-secondary)] text-right">Total %</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(detail.categories || []).map((cat) => (
                                    <Fragment key={`wk-cat-frag-${cat.id}`}>
                                        <tr key={`wk-cat-${cat.id}`} className="bg-black/[0.03] dark:bg-white/[0.04]">
                                            <td colSpan={6} className="px-3.5 py-2 text-xs font-bold text-[var(--ui-label)]">
                                                {cat.name} — <span className="tenant-text tabular-nums">{Number(cat.pct || 0).toFixed(1)}%</span> (+{Number(cat.delta_pct || 0).toFixed(1)}%)
                                            </td>
                                        </tr>
                                        {(cat.items || []).map((it) => (
                                            <tr key={it.id}>
                                                <td className="px-3.5 py-2 text-xs font-medium text-[var(--ui-label)]">
                                                    {it.name} <span className="text-[var(--ui-label-tertiary)]">({it.unit})</span>
                                                </td>
                                                <td className="px-3.5 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">{it.planned}</td>
                                                <td className="px-3.5 py-2 text-xs tabular-nums text-right text-[var(--ui-label-secondary)]">{it.previous}</td>
                                                <td className="px-3.5 py-2 text-xs tabular-nums font-semibold text-right tenant-text">{it.this_week}</td>
                                                <td className="px-3.5 py-2 text-xs tabular-nums font-semibold text-right text-[var(--ui-label)]">{it.total}</td>
                                                <td className="px-3.5 py-2 text-xs tabular-nums font-bold text-right text-[var(--ui-label)]">{Number(it.pct || 0).toFixed(1)}%</td>
                                            </tr>
                                        ))}
                                    </Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Editable Remarks Form */}
                    <form onSubmit={handleSaveRemarks} className="space-y-3.5">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                            <div>
                                <label htmlFor="wk-prob" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Problems / Delays</label>
                                <textarea
                                    id="wk-prob"
                                    rows={3}
                                    value={remarks.problems}
                                    onChange={(e) => setRemarks((p) => ({ ...p, problems: e.target.value }))}
                                    className="w-full px-3.5 py-2.5 rounded-2xl border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                                />
                            </div>
                            <div>
                                <label htmlFor="wk-next" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">Planned Activities – Next Week</label>
                                <textarea
                                    id="wk-next"
                                    rows={3}
                                    value={remarks.next_week_plan}
                                    onChange={(e) => setRemarks((p) => ({ ...p, next_week_plan: e.target.value }))}
                                    className="w-full px-3.5 py-2.5 rounded-2xl border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                                />
                            </div>
                            <div>
                                <label htmlFor="wk-comm" className="block text-xs font-medium text-[var(--ui-label-secondary)] mb-1">General Comments</label>
                                <textarea
                                    id="wk-comm"
                                    rows={3}
                                    value={remarks.comments}
                                    onChange={(e) => setRemarks((p) => ({ ...p, comments: e.target.value }))}
                                    className="w-full px-3.5 py-2.5 rounded-2xl border border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] text-[16px] sm:text-sm text-[var(--ui-label)] outline-none"
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                            <SearchableSelect
                                value={remarks.status}
                                onChange={(val) => setRemarks((p) => ({ ...p, status: val }))}
                                showEmptyOption={false}
                                autoWidth={true}
                                options={[
                                    { value: 'final', label: 'Finalizat' },
                                    { value: 'draft', label: 'Ciornă' },
                                ]}
                                triggerClassName="!bg-[var(--ui-surface-subtle)] !text-[16px] sm:!text-sm font-semibold"
                            />
                            <button
                                type="submit"
                                disabled={saving}
                                className="ui-btn-primary disabled:opacity-60"
                            >
                                {saving ? 'Se salvează...' : 'Salvează observațiile Weekly'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Saved Weekly Reports Table */}
            <div className="ui-card overflow-hidden">
                {loading && !weeklies?.length ? (
                    <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">Se încarcă rapoartele săptămânale...</div>
                ) : !weeklies?.length ? (
                    <div className="p-8 text-center text-sm text-[var(--ui-label-secondary)]">
                        Nu există rapoarte săptămânale salvate pentru acest șantier.
                    </div>
                ) : (
                    <div className="overflow-x-auto" tabIndex={0}>
                        <table className="apple-table w-full text-left border-collapse">
                            <thead>
                                <tr>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Săptămâna</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Perioada</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Status</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)]">Modificat de</th>
                                    <th scope="col" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--ui-label-secondary)] text-right">Acțiuni</th>
                                </tr>
                            </thead>
                            <tbody>
                                {weeklies.map((w) => (
                                    <tr key={w.id}>
                                        <td className="px-4 py-3 text-sm font-bold tabular-nums text-[var(--ui-label)]">
                                            KW {w.week} / {w.year}
                                        </td>
                                        <td className="px-4 py-3 text-sm tabular-nums text-[var(--ui-label-secondary)]">
                                            {fmtRoDate(w.week_start)} – {fmtRoDate(w.week_end)}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-full ${
                                                w.status === 'final'
                                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                                    : 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
                                            }`}>
                                                {w.status === 'final' ? 'Finalizat' : 'Ciornă'}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-xs text-[var(--ui-label-secondary)]">
                                            {w.updated_by_email || '—'}
                                        </td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap">
                                            <div className="inline-flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => openExisting(w.id)}
                                                    aria-label={`Editează KW ${w.week}`}
                                                    title="Editează"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0"
                                                >
                                                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onPreviewPdf(`/admin/site-progress/weekly-reports/${w.id}/pdf`, `Weekly_Report_${config?.site_name}_KW${w.week}_${w.year}.pdf`)}
                                                    aria-label={`Previzualizează PDF KW ${w.week}`}
                                                    title="Previzualizează PDF"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0"
                                                >
                                                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => onDownloadPdf(`/admin/site-progress/weekly-reports/${w.id}/pdf`, `Weekly_Report_${config?.site_name}_KW${w.week}_${w.year}.pdf`)}
                                                    aria-label={`Descarcă PDF KW ${w.week}`}
                                                    title="Descarcă PDF"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0"
                                                >
                                                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDelete(w)}
                                                    aria-label={`Șterge KW ${w.week}`}
                                                    title="Șterge"
                                                    className="ui-btn-secondary ui-btn-icon !h-8 !w-8 !p-0 !text-red-600 dark:!text-red-400 hover:!bg-red-500/10"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                            </div>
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
