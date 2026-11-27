import { useState, useRef, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'

// Inline SVG flags — no emoji, no external deps
const FlagRO = () => (
    <svg viewBox="0 0 30 20" width="18" height="12" style={{borderRadius:2,display:'block'}}>
        <rect width="10" height="20" fill="#002B7F"/>
        <rect x="10" width="10" height="20" fill="#FCD116"/>
        <rect x="20" width="10" height="20" fill="#CE1126"/>
    </svg>
)
const FlagEN = () => (
    <svg viewBox="0 0 60 30" width="18" height="12" style={{borderRadius:2,display:'block'}}>
        <rect width="60" height="30" fill="#012169"/>
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="7"/>
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" strokeWidth="4.5"/>
        <path d="M30,0 V30 M0,15 H60" stroke="#fff" strokeWidth="10"/>
        <path d="M30,0 V30 M0,15 H60" stroke="#C8102E" strokeWidth="6"/>
    </svg>
)
const FlagDE = () => (
    <svg viewBox="0 0 30 20" width="18" height="12" style={{borderRadius:2,display:'block'}}>
        <rect width="30" height="7" y="0" fill="#000"/>
        <rect width="30" height="6" y="7" fill="#DD0000"/>
        <rect width="30" height="7" y="13" fill="#FFCE00"/>
    </svg>
)
const FlagFR = () => (
    <svg viewBox="0 0 30 20" width="18" height="12" style={{borderRadius:2,display:'block'}}>
        <rect width="10" height="20" fill="#002395"/>
        <rect x="10" width="10" height="20" fill="#fff"/>
        <rect x="20" width="10" height="20" fill="#ED2939"/>
    </svg>
)
const FlagHU = () => (
    <svg viewBox="0 0 30 20" width="18" height="12" style={{borderRadius:2,display:'block'}}>
        <rect width="30" height="7" y="0" fill="#CE2939"/>
        <rect width="30" height="6" y="7" fill="#fff"/>
        <rect width="30" height="7" y="13" fill="#477050"/>
    </svg>
)

const LANGUAGES = [
    { code: 'ro', label: 'RO', Flag: FlagRO },
    { code: 'en', label: 'EN', Flag: FlagEN },
    { code: 'de', label: 'DE', Flag: FlagDE },
    { code: 'fr', label: 'FR', Flag: FlagFR },
    { code: 'hu', label: 'HU', Flag: FlagHU },
]

export default function LanguageSelector({ variant = 'dark' }) {
    const { i18n } = useTranslation()
    const [isOpen, setIsOpen] = useState(false)
    const dropdownRef = useRef(null)
    
    const currentLangCode = i18n.language?.substring(0, 2) || 'ro'
    const activeLang = LANGUAGES.find(l => l.code === currentLangCode) || LANGUAGES[0]

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setIsOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    const change = (code) => {
        i18n.changeLanguage(code)
        localStorage.setItem('language', code)
        setIsOpen(false)
    }

    const isDark = variant === 'dark'

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                type="button"
                onClick={() => setIsOpen(!isOpen)}
                aria-label="Selecteaza limba"
                aria-expanded={isOpen}
                className={`flex items-center gap-1.5 px-2.5 h-8 rounded-full border transition-colors ${
                    isDark
                        ? 'border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-slate-200'
                        : 'border-black/[0.08] bg-black/[0.03] hover:bg-black/[0.06] text-slate-700'
                }`}
                style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em' }}
            >
                <activeLang.Flag />
                <span>{activeLang.label}</span>
                <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <div className="ui-glass-popover absolute right-0 mt-2 w-32 py-1 rounded-2xl z-50">
                    {LANGUAGES.map((lang) => {
                        const active = currentLangCode === lang.code
                        return (
                            <button
                                type="button"
                                key={lang.code}
                                onClick={() => change(lang.code)}
                                style={active ? { backgroundColor: 'var(--tenant-accent-soft)', color: 'var(--tenant-accent-text)' } : undefined}
                                className={`w-full flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold transition-colors ${
                                    active
                                        ? ''
                                        : 'text-slate-700 dark:text-slate-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                                }`}
                            >
                                <lang.Flag />
                                <span>{lang.label}</span>
                            </button>
                        )
                    })}
                </div>
            )}
        </div>
    )
}

