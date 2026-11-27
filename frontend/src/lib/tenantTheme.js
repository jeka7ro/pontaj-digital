const TENANT_STORAGE_KEY = 'pontaj_tenant_accent'
const DEFAULT_TENANT_ACCENT = '#2563EB'

function parseHex(hex) {
    return [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
    ]
}

function relLuminance([r, g, b]) {
    const toLinear = (c) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function contrastRatio(lumA, lumB) {
    const hi = Math.max(lumA, lumB)
    const lo = Math.min(lumA, lumB)
    return (hi + 0.05) / (lo + 0.05)
}

function mixToward(rgb, targetRgb, weight) {
    const r = Math.round(rgb[0] * (1 - weight) + targetRgb[0] * weight)
    const g = Math.round(rgb[1] * (1 - weight) + targetRgb[1] * weight)
    const b = Math.round(rgb[2] * (1 - weight) + targetRgb[2] * weight)
    return [r, g, b]
}

function toHex([r, g, b]) {
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function ensureAccessibleText(rgb, bgRgb, mixTargetRgb, minRatio = 4.6) {
    const bgLum = relLuminance(bgRgb)
    let candidate = rgb
    for (let step = 0; step <= 20; step++) {
        if (contrastRatio(relLuminance(candidate), bgLum) >= minRatio) {
            return toHex(candidate)
        }
        candidate = mixToward(rgb, mixTargetRgb, (step + 1) / 20)
    }
    return toHex(mixTargetRgb)
}

/**
 * Dynamically apply active tenant brand color onto <html> CSS variables.
 * Computes WCAG AA foreground contrast automatically for solid fills, Light text, and Dark text.
 */
export function applyTenantTheme(primaryHex, secondaryHex) {
    const hex = /^#[0-9a-fA-F]{6}$/.test(primaryHex) ? primaryHex : '#18181B'
    const rgb = parseHex(hex)
    const luminance = relLuminance(rgb)

    // Automatic WCAG AA readable text on top of --tenant-accent
    const fg = luminance > 0.42 ? '#111113' : '#FFFFFF'
    // Accessible text/icon tones on Light (#FFFFFF) and Dark (#1C1C1E) card surfaces
    const lightInk = ensureAccessibleText(rgb, [255, 255, 255], [17, 17, 19], 4.6)
    const darkInk = ensureAccessibleText(rgb, [28, 28, 30], [245, 245, 247], 4.6)

    const root = document.documentElement
    root.style.setProperty('--tenant-accent', hex)
    root.style.setProperty('--tenant-accent-fg', fg)
    root.style.setProperty('--tenant-accent-light-ink', lightInk)
    root.style.setProperty('--tenant-accent-dark-ink', darkInk)

    if (secondaryHex && /^#[0-9a-fA-F]{6}$/.test(secondaryHex)) {
        root.style.setProperty('--tenant-secondary', secondaryHex)
    } else {
        root.style.removeProperty('--tenant-secondary')
    }

    try {
        localStorage.setItem(TENANT_STORAGE_KEY, hex)
    } catch { /* ignore storage quota errors */ }
}

export function getTenantAccent() {
    try {
        const stored = localStorage.getItem(TENANT_STORAGE_KEY)
        if (stored && /^#[0-9a-fA-F]{6}$/.test(stored)) return stored
    } catch { /* ignore */ }
    return DEFAULT_TENANT_ACCENT
}

export function initTenantTheme() {
    const hex = getTenantAccent()
    applyTenantTheme(hex)
    if (typeof window !== 'undefined') {
        window.__applyTenantTheme = applyTenantTheme
    }
}
