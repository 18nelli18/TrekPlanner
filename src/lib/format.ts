const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const NB = '\u00a0'

export const km = (m: number) => `${nf1.format(m / 1000)}${NB}km`
export const metres = (m: number) => `${nf0.format(Math.round(m))}${NB}m`
export const megabytes = (bytes: number) => `${nf0.format(Math.max(1, bytes / 1e6))}${NB}Mo`
export const climb = (m: number) => `+${metres(Math.round(m / 10) * 10)}`
export const drop = (m: number) => `−${metres(Math.round(m / 10) * 10)}`

export function duration(hours: number): string {
  const min = Math.round((hours * 60) / 5) * 5
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}${NB}min`
  return `${h}${NB}h${m ? `${NB}${String(m).padStart(2, '0')}` : ''}`
}

export function parseClock(s: string): number {
  const [h, m] = s.split(':').map(Number)
  return h + (m || 0) / 60
}

export function clock(hours: number): string {
  // Au quart d'heure près serait trop grossier, à la minute près serait mentir.
  const min = Math.round((hours * 60) / 5) * 5
  const day = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  return `${String(h).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}${day ? ` (+${day} j)` : ''}`
}

/** « 2027-07-12 » + n jours, en date locale. */
export function dayDate(start: string, offset: number): Date {
  const [y, m, d] = start.split('-').map(Number)
  return new Date(y, m - 1, d + offset, 12)
}

const dShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
export const shortDate = (d: Date) => dShort.format(d)
