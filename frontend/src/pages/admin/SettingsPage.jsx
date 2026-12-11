import { useState, useRef } from 'react'
import { Save, Building2, Clock, Bell, Globe, Upload, Image, X, Palette, RotateCcw } from 'lucide-react'
import api from '../../lib/api'
import { useUIStore } from '../../store/uiStore'
import { useTranslation } from 'react-i18next'
import { applyTenantTheme, getTenantAccent } from '../../lib/tenantTheme'
import SearchableSelect from '../../components/SearchableSelect'

const TENANT_ACCENT_PRESETS = [
    { name: 'Cobalt Default', hex: '#2563EB' },
    { name: 'Executive Ink', hex: '#0F172A' },
    { name: 'Crimson Studio', hex: '#E11D48' },
    { name: 'Amber Gold', hex: '#FACC15' },
    { name: 'Forest', hex: '#059669' },
    { name: 'Royal Plum', hex: '#7C3AED' },
]

const API_BASE = import.meta.env.VITE_API_URL?.replace('/api', '') || ''

export default function SettingsPage() {
    const { t } = useTranslation()
    const { showDialog } = useUIStore()
    const [settings, setSettings] = useState({
        // Organization
        org_name: '',
        org_logo: '',
        org_contact: '',
        org_phone: '',

        // Timesheet
        work_hours_start: '08:00',
        work_hours_end: '17:00',
        break_duration: 30,
        auto_approve_managers: true,
        require_photos: false,

        // Notifications
        email_notifications: true,
        approval_reminders: true,
        rejection_notifications: true,

        // System
        date_format: 'DD/MM/YYYY',
        time_format: '24h',
        language: 'ro',
        timezone: 'Europe/Berlin'
    })

    const [activeTab, setActiveTab] = useState('organization')
    const [accentHex, setAccentHex] = useState(() => getTenantAccent())
    const [logoFile, setLogoFile] = useState(null)
    const [logoPreview, setLogoPreview] = useState(null)
    const [uploading, setUploading] = useState(false)
    const logoInputRef = useRef(null)

    const handleLogoSelect = (e) => {
        const file = e.target.files[0]
        if (!file) return
        setLogoFile(file)
        const reader = new FileReader()
        reader.onload = (ev) => setLogoPreview(ev.target.result)
        reader.readAsDataURL(file)
    }

    const handleLogoUpload = async () => {
        if (!logoFile) return
        try {
            setUploading(true)
            const fd = new FormData()
            fd.append('file', logoFile)
            const resp = await api.post('/admin/upload-logo', fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            })
            setSettings(prev => ({ ...prev, org_logo: resp.data.logo_url }))
            setLogoFile(null)
            showDialog({ type: 'info', title: 'Succes', message: 'Logo încărcat cu succes!', confirmText: 'OK', cancelText: null })
        } catch (err) {
            showDialog({ type: 'danger', title: 'Eroare Încărcare', message: 'Eroare la încărcare: ' + (err.response?.data?.detail || err.message), confirmText: 'OK', cancelText: null })
        } finally {
            setUploading(false)
        }
    }

    const handleSave = () => {
        // TODO: Save to backend
        showDialog({ type: 'info', title: 'Salvat', message: 'Setările au fost salvate cu succes!', confirmText: 'OK', cancelText: null })
    }

    const handleAccentChange = (hex) => {
        if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
            setAccentHex(hex.toUpperCase())
            applyTenantTheme(hex)
        }
    }

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto">
            {/* Header */}
            <div className="mb-5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Setări</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">Configurează aplicația și tema activă</p>
            </div>

            {/* Tabs */}
            <div className="mb-6 border-b border-[var(--ui-separator)] overflow-x-auto hide-scrollbar">
                <div className="flex gap-2 sm:gap-4 min-w-max">
                    <TabButton
                        active={activeTab === 'organization'}
                        onClick={() => setActiveTab('organization')}
                        icon={Building2}
                        label="Organizație"
                    />
                    <TabButton
                        active={activeTab === 'timesheet'}
                        onClick={() => setActiveTab('timesheet')}
                        icon={Clock}
                        label="Pontaje"
                    />
                    <TabButton
                        active={activeTab === 'notifications'}
                        onClick={() => setActiveTab('notifications')}
                        icon={Bell}
                        label="Notificări"
                    />
                    <TabButton
                        active={activeTab === 'system'}
                        onClick={() => setActiveTab('system')}
                        icon={Globe}
                        label="Sistem"
                    />
                </div>
            </div>

            {/* Content */}
            <div className="ui-card p-6">
                {activeTab === 'organization' && (
                    <div className="space-y-6">
                        <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">Informații Organizație</h2>

                        {/* Logo Upload Section */}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-3">Logo Organizație</label>
                            <div className="flex items-start gap-6">
                                {/* Preview */}
                                <div className="w-24 h-24 rounded-xl border-2 border-dashed border-[var(--ui-separator-strong)] bg-[var(--ui-surface-subtle)] flex items-center justify-center overflow-hidden flex-shrink-0">
                                    {(logoPreview || settings.org_logo) ? (
                                        <img
                                            src={logoPreview || (settings.org_logo?.startsWith('http') ? settings.org_logo : `${API_BASE}${settings.org_logo || ''}`)}
                                            alt="Logo"
                                            className="w-full h-full object-contain p-1"
                                        />
                                    ) : (
                                        <Image className="w-8 h-8 text-slate-400" aria-hidden="true" />
                                    )}
                                </div>
                                {/* Upload controls */}
                                <div className="flex-1 space-y-2">
                                    <input
                                        ref={logoInputRef}
                                        type="file"
                                        accept="image/*"
                                        onChange={handleLogoSelect}
                                        className="hidden"
                                    />
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => logoInputRef.current?.click()}
                                            className="ui-btn-secondary flex items-center gap-2 text-sm"
                                        >
                                            <Upload className="w-4 h-4" aria-hidden="true" />
                                            Alege fișier
                                        </button>
                                        {logoFile && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={handleLogoUpload}
                                                    disabled={uploading}
                                                    className="ui-btn-primary text-sm disabled:opacity-50"
                                                >
                                                    {uploading ? 'Se încarcă...' : 'Încarcă'}
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label="Elimină fișierul selectat"
                                                    onClick={() => { setLogoFile(null); setLogoPreview(null) }}
                                                    className="min-w-[36px] min-h-[36px] flex items-center justify-center p-2 text-slate-400 hover:text-red-500 rounded-full hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
                                                >
                                                    <X className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                    {logoFile && (
                                        <p className="text-xs text-slate-500">{logoFile.name}</p>
                                    )}
                                    <p className="text-xs text-slate-400">Formate: JPG, PNG, SVG, WebP. Max 2MB.</p>
                                </div>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Nume Companie</label>
                            <input
                                type="text"
                                value={settings.org_name}
                                onChange={(e) => setSettings({ ...settings, org_name: e.target.value })}
                                className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full focus:ring-2 focus:ring-[var(--tenant-accent)] focus:border-[var(--tenant-accent)] outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Email Contact</label>
                            <input
                                type="email"
                                value={settings.org_contact}
                                onChange={(e) => setSettings({ ...settings, org_contact: e.target.value })}
                                className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full focus:ring-2 focus:ring-[var(--tenant-accent)] focus:border-[var(--tenant-accent)] outline-none"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Telefon</label>
                            <input
                                type="tel"
                                value={settings.org_phone}
                                onChange={(e) => setSettings({ ...settings, org_phone: e.target.value })}
                                className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full focus:ring-2 focus:ring-[var(--tenant-accent)] focus:border-[var(--tenant-accent)] outline-none"
                            />
                        </div>
                    </div>
                )}

                {activeTab === 'timesheet' && (
                    <div className="space-y-6">
                        <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">Setări Pontaje</h2>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Oră Start Implicit</label>
                                <input
                                    type="time"
                                    value={settings.work_hours_start}
                                    onChange={(e) => setSettings({ ...settings, work_hours_start: e.target.value })}
                                    className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full focus:ring-2 focus:ring-[var(--tenant-accent)] focus:border-[var(--tenant-accent)] outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Oră Sfârșit Implicit</label>
                                <input
                                    type="time"
                                    value={settings.work_hours_end}
                                    onChange={(e) => setSettings({ ...settings, work_hours_end: e.target.value })}
                                    className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full focus:ring-2 focus:ring-[var(--tenant-accent)] focus:border-[var(--tenant-accent)] outline-none"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Durată Pauză (minute)</label>
                            <input
                                type="number"
                                value={settings.break_duration}
                                onChange={(e) => setSettings({ ...settings, break_duration: parseInt(e.target.value) })}
                                className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-full focus:ring-2 focus:ring-[var(--tenant-accent)] focus:border-[var(--tenant-accent)] outline-none"
                            />
                        </div>

                        <div className="space-y-3">
                            <label className="flex items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={settings.auto_approve_managers}
                                    onChange={(e) => setSettings({ ...settings, auto_approve_managers: e.target.checked })}
                                    className="w-4 h-4 rounded border-slate-300"
                                />
                                <span className="text-sm font-medium text-slate-700">Auto-aprobare pentru manageri</span>
                            </label>

                            <label className="flex items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={settings.require_photos}
                                    onChange={(e) => setSettings({ ...settings, require_photos: e.target.checked })}
                                    className="w-4 h-4 rounded border-slate-300"
                                />
                                <span className="text-sm font-medium text-slate-700">Obligă încărcarea fotografiilor</span>
                            </label>
                        </div>
                    </div>
                )}

                {activeTab === 'notifications' && (
                    <div className="space-y-6">
                        <h2 className="text-xl font-bold text-slate-900 mb-4">Setări Notificări</h2>

                        <div className="space-y-4">
                            <label className="flex items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={settings.email_notifications}
                                    onChange={(e) => setSettings({ ...settings, email_notifications: e.target.checked })}
                                    className="w-4 h-4 rounded border-slate-300"
                                />
                                <div>
                                    <p className="text-sm font-medium text-slate-700">Notificări Email</p>
                                    <p className="text-xs text-slate-500">Primește notificări pe email</p>
                                </div>
                            </label>

                            <label className="flex items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={settings.approval_reminders}
                                    onChange={(e) => setSettings({ ...settings, approval_reminders: e.target.checked })}
                                    className="w-4 h-4 rounded border-slate-300"
                                />
                                <div>
                                    <p className="text-sm font-medium text-slate-700">Reminder-uri Aprobare</p>
                                    <p className="text-xs text-slate-500">Notificări pentru pontaje neaprobate</p>
                                </div>
                            </label>

                            <label className="flex items-center gap-3">
                                <input
                                    type="checkbox"
                                    checked={settings.rejection_notifications}
                                    onChange={(e) => setSettings({ ...settings, rejection_notifications: e.target.checked })}
                                    className="w-4 h-4 rounded border-slate-300"
                                />
                                <div>
                                    <p className="text-sm font-medium text-slate-700">Notificări Respingere</p>
                                    <p className="text-xs text-slate-500">Anunță angajații când pontajele sunt respinse</p>
                                </div>
                            </label>
                        </div>
                    </div>
                )}

                {activeTab === 'system' && (
                    <div className="space-y-6">
                        <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-4">Setări Sistem</h2>

                        {/* Tenant Brand Accent Theme (Dynamic OKLCH Engine) */}
                        <div className="ui-inset-card p-4 sm:p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-9 h-9 rounded-xl tenant-soft tenant-text flex items-center justify-center shrink-0">
                                        <Palette className="w-4 h-4" aria-hidden="true" />
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Culoare Accent Tenant (--tenant-accent)</h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">Aplicată live pe Chrome, butoane, tab-uri și grafice cu contrast WCAG automat</p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleAccentChange('#2563EB')}
                                    className="ui-btn-secondary text-xs h-8 px-3"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    Resetează
                                </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--ui-surface)] border border-[var(--ui-separator-strong)] cursor-pointer text-xs font-semibold tabular-nums">
                                    <input
                                        type="color"
                                        aria-label="Alege culoarea accentului"
                                        value={accentHex}
                                        onChange={(e) => handleAccentChange(e.target.value)}
                                        className="w-6 h-6 rounded-full border-0 bg-transparent cursor-pointer p-0"
                                    />
                                    <span>{accentHex}</span>
                                </label>

                                <div className="flex flex-wrap items-center gap-2">
                                    {TENANT_ACCENT_PRESETS.map((preset) => {
                                        const isSelected = accentHex.toUpperCase() === preset.hex.toUpperCase()
                                        return (
                                            <button
                                                type="button"
                                                key={preset.hex}
                                                onClick={() => handleAccentChange(preset.hex)}
                                                aria-label={`Aplică tema ${preset.name} (${preset.hex})`}
                                                aria-pressed={isSelected}
                                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                                                    isSelected
                                                        ? 'border-[var(--tenant-accent)] bg-[var(--ui-surface)] text-slate-900 dark:text-white shadow-sm ring-2 ring-[var(--tenant-accent-soft)]'
                                                        : 'border-[var(--ui-separator)] bg-[var(--ui-surface)] text-slate-600 dark:text-slate-300 hover:border-[var(--ui-separator-strong)]'
                                                }`}
                                            >
                                                <span className="w-3 h-3 rounded-full shrink-0 border border-black/15" style={{ backgroundColor: preset.hex }} aria-hidden="true" />
                                                <span>{preset.name}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        </div>

                        <div>
                            <label htmlFor="settings-date-format" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Format Dată</label>
                            <SearchableSelect
                                id="settings-date-format"
                                showEmptyOption={false}
                                allowClear={false}
                                value={settings.date_format}
                                onChange={(val) => setSettings({ ...settings, date_format: val })}
                                searchPlaceholder="Caută format..."
                                triggerClassName="!rounded-full"
                                options={[
                                    { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (17/02/2026)' },
                                    { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY (02/17/2026)' },
                                    { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (2026-02-17)' },
                                ]}
                            />
                        </div>

                        <div>
                            <label htmlFor="settings-time-format" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Format Oră</label>
                            <SearchableSelect
                                id="settings-time-format"
                                showEmptyOption={false}
                                allowClear={false}
                                value={settings.time_format}
                                onChange={(val) => setSettings({ ...settings, time_format: val })}
                                searchPlaceholder="Caută format..."
                                triggerClassName="!rounded-full"
                                options={[
                                    { value: '24h', label: '24 ore (14:30)' },
                                    { value: '12h', label: '12 ore (2:30 PM)' },
                                ]}
                            />
                        </div>

                        <div>
                            <label htmlFor="settings-language" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Limbă</label>
                            <SearchableSelect
                                id="settings-language"
                                showEmptyOption={false}
                                allowClear={false}
                                value={settings.language}
                                onChange={(val) => setSettings({ ...settings, language: val })}
                                searchPlaceholder="Caută limbă..."
                                triggerClassName="!rounded-full"
                                options={[
                                    { value: 'ro', label: 'Română' },
                                    { value: 'en', label: 'English' },
                                ]}
                            />
                        </div>

                        <div>
                            <label htmlFor="settings-timezone" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">Fus Orar</label>
                            <SearchableSelect
                                id="settings-timezone"
                                showEmptyOption={false}
                                allowClear={false}
                                value={settings.timezone}
                                onChange={(val) => setSettings({ ...settings, timezone: val })}
                                searchPlaceholder="Caută fus orar..."
                                triggerClassName="!rounded-full"
                                options={[
                                    { value: 'Europe/Berlin', label: 'Europe/Berlin (GMT+2)' },
                                    { value: 'Europe/London', label: 'Europe/London (GMT+0)' },
                                    { value: 'America/New_York', label: 'America/New_York (GMT-5)' },
                                ]}
                            />
                        </div>
                    </div>
                )}

                {/* Save Button */}
                <div className="mt-8 pt-6 border-t border-[var(--ui-separator)]">
                    <button
                        type="button"
                        onClick={handleSave}
                        className="ui-btn-primary h-11 px-6 rounded-xl text-sm shadow-sm"
                    >
                        <Save className="w-4 h-4" aria-hidden="true" />
                        Salvează Setările
                    </button>
                </div>
            </div>
        </div>
    )
}

function TabButton({ active, onClick, icon: Icon, label }) {
    return (
        <button
            type="button"
            onClick={onClick}
            style={active ? { borderColor: 'var(--tenant-accent)', color: 'var(--tenant-accent-text)' } : undefined}
            className={`flex items-center gap-2 px-4 py-3 border-b-2 transition-colors whitespace-nowrap ${active
                ? 'font-semibold'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
        >
            <Icon className="w-5 h-5" aria-hidden="true" />
            <span className="font-medium">{label}</span>
        </button>
    )
}
