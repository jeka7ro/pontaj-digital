import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdminStore } from '../../store/adminStore'
import { Camera, ArrowLeft } from 'lucide-react'
import PhotoUpload from '../../components/PhotoUpload'
import PhotoGallery from '../../components/PhotoGallery'
import { useTranslation } from 'react-i18next'

export default function PhotoTestPage() {
    const { t } = useTranslation()
    const navigate = useNavigate()
    const { admin } = useAdminStore()
    const [testTimesheetId, setTestTimesheetId] = useState('test-timesheet-123')
    const [refreshKey, setRefreshKey] = useState(0)

    const handleUploadSuccess = (data) => {
        console.log('Photo uploaded:', data)
        // Refresh gallery
        setRefreshKey(prev => prev + 1)
    }

    return (
        <div className="w-full">
            {/* Header */}
            <div className="mb-6">
                <button
                    type="button"
                    onClick={() => navigate('/admin/dashboard')}
                    className="flex items-center gap-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white mb-4"
                >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    Înapoi la Dashboard
                </button>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Test Încărcare Fotografii</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">Testează funcționalitatea de upload pentru pontaje</p>
            </div>

            {/* Test Timesheet ID Input */}
            <div className="ui-card p-6 mb-6">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-2">
                    Timesheet ID (pentru test)
                </label>
                <input
                    type="text"
                    value={testTimesheetId}
                    onChange={(e) => setTestTimesheetId(e.target.value)}
                    className="w-full px-4 py-2 border border-[var(--ui-separator-strong)] bg-[var(--ui-surface)] text-[var(--ui-label)] rounded-2xl focus:ring-2 focus:ring-[var(--tenant-accent-soft)] focus:border-[var(--tenant-accent)] outline-none"
                    placeholder="test-timesheet-123"
                />
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
                    Acest ID va fi folosit pentru a asocia fotografiile cu un pontaj specific
                </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Upload Section */}
                <div>
                    <PhotoUpload
                        timesheetId={testTimesheetId}
                        onUploadSuccess={handleUploadSuccess}
                        maxPhotos={10}
                    />
                </div>

                {/* Gallery Section */}
                <div>
                    <PhotoGallery
                        key={refreshKey}
                        timesheetId={testTimesheetId}
                        canDelete={true}
                    />
                </div>
            </div>

            {/* Info Card */}
            <div className="mt-6 ui-inset-card p-6">
                <h3 className="font-semibold text-slate-900 dark:text-white mb-2">Informații</h3>
                <ul className="text-sm text-slate-600 dark:text-slate-300 space-y-1">
                    <li>• Fotografiile sunt salvate în <code className="bg-black/[0.06] dark:bg-white/[0.08] px-2 py-0.5 rounded">/backend/uploads/sites/</code></li>
                    <li>• Dimensiune maximă: 10MB per fotografie</li>
                    <li>• Formate acceptate: JPEG, PNG, WebP</li>
                    <li>• Imaginile sunt redimensionate automat la max 1920x1080</li>
                    <li>• Se creează automat thumbnail-uri de 300x300px</li>
                </ul>
            </div>
        </div>
    )
}
