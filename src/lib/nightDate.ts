// Observing-night helpers. Kept free of imports: the store reaches this file
// through shared flats, so anything pulled in here lands in the start-up chunk.

const HOUR_MS = 3_600_000

/** FITS DATE-OBS is UTC; capture software usually omits the zone. */
export function parseDateObs(s: string | null | undefined): Date | null {
  if (!s || !s.trim()) return null
  const trimmed = s.trim()
  const hasZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed)
  const d = new Date(hasZone ? trimmed : `${trimmed}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

/** WBPP splits path tokens `KEY_VALUE` on `_`, so values keep only [A-Za-z0-9-]. */
export function sanitizeKeywordValue(s: string): string {
  const v = s.replace(/[^A-Za-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return v || 'unknown'
}

/** Observing night: earliest exposure minus 12 h, so a session crossing
 *  midnight keeps one date. Without timestamps, the session folder name. */
export function nightDateFor(dates: Date[], sessionName: string): string {
  if (dates.length === 0) return sanitizeKeywordValue(sessionName)
  const earliest = Math.min(...dates.map((d) => d.getTime()))
  return new Date(earliest - 12 * HOUR_MS).toISOString().slice(0, 10)
}
