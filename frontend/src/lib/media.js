const API_BASE = import.meta.env.VITE_API_URL?.replace('/api', '') || ''

/**
 * Resolve stored media/document paths cleanly across Supabase URLs and backend /api/uploads paths.
 */
export function resolveMediaUrl(url) {
    if (!url) return ''
    if (/^(https?:|blob:|data:)/i.test(url)) return url
    if (url.startsWith('/')) return `${API_BASE}${url}`
    return `${API_BASE}/${url}`
}

/**
 * Check whether a URL points to a PDF even if signed URLs contain query parameters.
 */
export function isPdfUrl(url) {
    if (!url || typeof url !== 'string') return false
    const clean = url.split('?')[0].split('#')[0].toLowerCase()
    return clean.endsWith('.pdf')
}
