const BERLIN_TZ = 'Europe/Berlin'

/**
 * Return today's YYYY-MM-DD date string in Europe/Berlin timezone.
 */
export function getTodayBerlin() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: BERLIN_TZ })
}

/**
 * Format any Date (or date-like value) as YYYY-MM-DD in Europe/Berlin timezone.
 */
export function formatDateBerlin(value = new Date()) {
    const d = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(d.getTime())) return getTodayBerlin()
    return d.toLocaleDateString('sv-SE', { timeZone: BERLIN_TZ })
}

/**
 * Return YYYY-MM-DD offset by deltaDays from a YYYY-MM-DD date (defaults to today in Europe/Berlin).
 */
export function addDaysBerlin(dateStrOrDelta, maybeDelta) {
    let baseStr
    let delta
    if (typeof dateStrOrDelta === 'number') {
        baseStr = getTodayBerlin()
        delta = dateStrOrDelta
    } else {
        baseStr = dateStrOrDelta || getTodayBerlin()
        delta = Number(maybeDelta || 0)
    }
    const [y, m, d] = baseStr.split('-').map(Number)
    const utcMidday = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta, 12, 0, 0))
    return utcMidday.toISOString().split('T')[0]
}

/**
 * Return YYYY-MM-01 for the current month in Europe/Berlin timezone.
 */
export function getMonthStartBerlin() {
    const today = getTodayBerlin()
    return `${today.slice(0, 7)}-01`
}

/**
 * Return YYYY-MM-DDTHH:mm in Europe/Berlin timezone for datetime-local inputs.
 */
export function getNowDateTimeLocalBerlin() {
    const now = new Date()
    const datePart = now.toLocaleDateString('sv-SE', { timeZone: BERLIN_TZ })
    const timePart = now.toLocaleTimeString('sv-SE', {
        timeZone: BERLIN_TZ,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    })
    return `${datePart}T${timePart}`
}
