import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdminStore } from '../../store/adminStore'
import api from '../../lib/api'
import { Mail, Lock, ArrowRight, Loader2, Eye, EyeOff, Check } from 'lucide-react'

export default function AdminLogin() {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [rememberMe, setRememberMe] = useState(false)

    // Load saved credentials on mount
    useEffect(() => {
        const saved = localStorage.getItem('pontaj_admin_saved_login')
        if (saved) {
            try {
                const { email: savedEmail, password: savedPassword } = JSON.parse(saved)
                setEmail(savedEmail || '')
                setPassword(savedPassword || '')
                setRememberMe(true)
            } catch (e) { }
        }
    }, [])

    const navigate = useNavigate()
    const setAuth = useAdminStore((state) => state.setAuth)

    const handleSubmit = async (e) => {
        e.preventDefault()
        setError('')
        setLoading(true)

        try {
            const response = await api.post('/admin/login', {
                email,
                password
            })

            const { access_token, admin } = response.data
            
            // Save or clear credentials
            if (rememberMe) {
                localStorage.setItem('pontaj_admin_saved_login', JSON.stringify({ email, password }))
            } else {
                localStorage.removeItem('pontaj_admin_saved_login')
            }

            setAuth(admin, access_token)
            navigate('/admin/dashboard')
        } catch (err) {
            setError(err.response?.data?.detail || 'Eroare la autentificare')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div
            className="min-h-[100dvh] flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-x-hidden"
            style={{
                backgroundColor: '#0C0C0E',
                backgroundImage: 'radial-gradient(ellipse 75% 50% at 50% 0%, color-mix(in oklch, var(--tenant-accent) 16%, transparent), transparent 65%)',
            }}
        >
            <div className="w-full max-w-[410px] relative z-10">
                {/* Brand Logo & Title */}
                <div className="text-center mb-5">
                    <div className="inline-flex items-center justify-center w-24 h-24 mb-2 drop-shadow-xl">
                        <img src="/favicon.png" alt="Logo Smart Timesheet" className="w-full h-full object-contain" />
                    </div>
                    <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#F5F5F7]">
                        Smart Timesheet
                    </h1>
                </div>

                {/* Minimalist White Pill Card (matches reference, no Forgot Password / Google buttons) */}
                <div className="bg-white text-[#1D1D1F] rounded-[28px] p-7 sm:p-9 shadow-[0_24px_64px_rgba(0,0,0,0.48),0_0_0_1px_rgba(255,255,255,0.08)]">
                    <form onSubmit={handleSubmit} className="space-y-5">
                        {/* Email Input */}
                        <div>
                            <label htmlFor="admin-email" className="block text-sm font-semibold text-[#1D1D1F] mb-2">
                                Adresă email
                            </label>
                            <div className="relative flex items-center">
                                <Mail className="w-[18px] h-[18px] text-[#8E8E93] pointer-events-none absolute left-4" aria-hidden="true" />
                                <input
                                    id="admin-email"
                                    name="email"
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full h-12 pl-11 pr-4 bg-white border border-[#E5E5EA] rounded-full
                                               text-[#1D1D1F] text-base sm:text-[15px] font-medium
                                               placeholder:text-[#8E8E93] placeholder:font-normal
                                               shadow-[0_1px_2px_rgba(0,0,0,0.03)]
                                               focus:border-[var(--tenant-accent)] focus:ring-4 focus:ring-[var(--tenant-accent-soft)]
                                               focus:outline-none focus-visible:outline-none transition-all duration-150"
                                    placeholder="email@companie.ro"
                                    autoComplete="username"
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    enterKeyHint="next"
                                    required
                                />
                            </div>
                        </div>

                        {/* Password Input */}
                        <div>
                            <label htmlFor="admin-password" className="block text-sm font-semibold text-[#1D1D1F] mb-2">
                                Parolă
                            </label>
                            <div className="relative flex items-center">
                                <Lock className="w-[18px] h-[18px] text-[#8E8E93] pointer-events-none absolute left-4" aria-hidden="true" />
                                <input
                                    id="admin-password"
                                    name="password"
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="w-full h-12 pl-11 pr-12 bg-white border border-[#E5E5EA] rounded-full
                                               text-[#1D1D1F] text-base sm:text-[15px] font-medium
                                               placeholder:text-[#8E8E93] placeholder:font-normal
                                               shadow-[0_1px_2px_rgba(0,0,0,0.03)]
                                               focus:border-[var(--tenant-accent)] focus:ring-4 focus:ring-[var(--tenant-accent-soft)]
                                               focus:outline-none focus-visible:outline-none transition-all duration-150"
                                    placeholder="••••••••"
                                    autoComplete="current-password"
                                    enterKeyHint="done"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    aria-label={showPassword ? 'Ascunde parola' : 'Arată parola'}
                                    aria-pressed={showPassword}
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#8E8E93] hover:text-[#1D1D1F] transition-colors"
                                >
                                    {showPassword ? <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" /> : <Eye className="w-[18px] h-[18px]" aria-hidden="true" />}
                                </button>
                            </div>
                        </div>

                        {/* Remember Me (circular toggle matching reference) */}
                        <label className="inline-flex items-center gap-3 cursor-pointer select-none min-h-[44px] py-1">
                            <input
                                type="checkbox"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                                className="sr-only peer"
                            />
                            <span
                                style={rememberMe ? { backgroundColor: 'var(--tenant-accent)', borderColor: 'var(--tenant-accent)', color: 'var(--tenant-accent-fg)' } : undefined}
                                className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all shrink-0 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--tenant-accent)] ${rememberMe ? '' : 'border-[#D1D1D6] bg-white'}`}
                            >
                                {rememberMe && <Check className="w-3 h-3" strokeWidth={3} aria-hidden="true" />}
                            </span>
                            <span className="text-sm font-medium text-[#48484A]">
                                Ține-mă minte pe acest dispozitiv
                            </span>
                        </label>

                        {/* Error Message */}
                        {error && (
                            <div role="alert" className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 scale-in">
                                <p className="text-red-700 text-sm font-medium">{error}</p>
                            </div>
                        )}

                        {/* Submit Button */}
                        <button
                            type="submit"
                            disabled={loading}
                            style={{
                                background: 'var(--tenant-accent-gradient)',
                                color: 'var(--tenant-accent-fg)',
                                boxShadow: '0 8px 22px -6px var(--tenant-accent-shadow), inset 0 1px 0 rgba(255, 255, 255, 0.25)',
                            }}
                            className="w-full h-12 px-6 rounded-full font-semibold text-[15px]
                                       transition-all active:scale-[0.985] hover:brightness-105
                                       disabled:opacity-50 disabled:cursor-not-allowed
                                       flex items-center justify-center gap-2 group"
                        >
                            {loading ? (
                                <>
                                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                                    <span>Se autentifică...</span>
                                </>
                            ) : (
                                <>
                                    <span>Intră în cont</span>
                                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                                </>
                            )}
                        </button>
                    </form>
                </div>

                {/* Subtle Footer Links Outside Card */}
                <div className="mt-6 text-center flex flex-col items-center justify-center fade-in stagger-2 gap-2.5">
                    <a href="/" className="inline-flex items-center min-h-[44px] px-3 text-sm text-[#AEAEB2] hover:text-white transition-colors font-medium">
                        ← Acces muncitori
                    </a>
                    <p className="text-xs text-[#8E8E93] font-medium">
                        © {new Date().getFullYear()} Pontaj Digital ·{' '}
                        <a href="https://getapp.ro" target="_blank" rel="noopener noreferrer" className="text-[#C7C7CC] hover:text-white underline underline-offset-4 transition-colors">
                            getapp.ro
                        </a>
                    </p>
                </div>
            </div>
        </div>
    )
}
