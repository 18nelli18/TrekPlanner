import type { LngLat, TravelMode, TravelStep } from '../types'
import { dayDate } from './format'
import { HttpError, queue, wait } from './net'
import { properName } from './names'

/*
 * Horaires de train, de car et de navette : Transitous, service bénévole qui réunit les horaires publiés
 * par les transporteurs. Une recherche ne part que sur un clic, une à la fois.
 */
const API = 'https://api.transitous.org/api/v5/plan'
const run = queue(1)

interface MotisPlace { name: string }
interface MotisLeg {
  mode: string
  from: MotisPlace
  to: MotisPlace
  startTime: string
  endTime: string
  duration: number
  displayName?: string
  agencyName?: string
  routeShortName?: string
}
export interface MotisPlan {
  itineraries: { startTime: string; endTime: string; legs: MotisLeg[] }[]
  nextPageCursor?: string
}

export interface Journey {
  id: string
  /** Jour du départ, « 2027-01-09 ». */
  day: string
  minutes: number
  changes: number
  steps: Omit<TravelStep, 'id'>[]
}

export interface Search {
  from: LngLat
  to: LngLat
  /** Noms à afficher aux deux bouts, quand on y va à pied. */
  names: [string, string]
  /** Bout où l'on n'a donné qu'une ville : la marche jusqu'à la gare n'y a pas de sens. */
  vague?: 'start' | 'end'
  date: string
  after: string
}

/** La suite d'une recherche, avec le jour réellement interrogé : le service, lui, ne vérifie pas que c'est le bon. */
export interface Page { cursor: string; date: string }

export interface Results {
  journeys: Journey[]
  /** Jour réellement interrogé : un autre si les horaires voulus ne sont pas encore publiés. */
  date: string
  /** Absent quand il n'y a plus de départ ce jour-là. */
  next?: Page
}

const MODE: [RegExp, TravelMode][] = [
  [/RAIL|LONG_DISTANCE|SUBURBAN/, 'train'],
  [/BUS|COACH/, 'car'],
  [/TRAM|SUBWAY|METRO/, 'tram'],
  [/FUNICULAR|LIFT|CABLE/, 'cable'],
  [/FERRY/, 'bateau'],
  [/AIRPLANE/, 'avion'],
  [/WALK/, 'pied'],
]
/** En dessous, marcher jusqu'au quai ne mérite pas une ligne. */
const WALK_MIN = 5

const paris = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
const hm = (iso: string) => paris.format(new Date(iso))
const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/** « 2027-01-09 » et « 06:00 » à Paris, en temps universel. */
export function parisTime(date: string, time: string): string {
  const guess = new Date(`${date}T${time}:00Z`)
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' }).formatToParts(guess)
  const offset = Number(/GMT([+-]\d+)/.exec(parts.find((p) => p.type === 'timeZoneName')!.value)?.[1] ?? 0)
  return new Date(guess.getTime() - offset * 36e5).toISOString().replace('.000', '')
}

/** Les noms arrivent de chaque transporteur, avec ses quais, ses majuscules et son anglais. */
export const stopName = (raw: string) => {
  const s = raw === raw.toUpperCase() ? properName(raw.toLowerCase()) : raw
  return s
    .replace(/\s+Hall [\d\s,-]+$/i, '')
    .replace(/\s*\((central )?bus station\)$/i, ', gare routière')
    .replace(/gare routiere/i, (m) => `${m[0]}are routière`)
}
/** « Gare routière » seule ne dit pas laquelle : on ajoute la gare d'où l'on vient. */
const located = (name: string, near?: string) => (near && !/[,\d]/.test(near) && /^gare routière$/i.test(name) ? `${near}, gare routière` : name)

/** Numéro du train ou de la ligne ; sans numéro, le transporteur en dit plus. */
function line(l: MotisLeg): string {
  const name = l.displayName || l.routeShortName || ''
  return name.length > 3 || /\d/.test(name) || !l.agencyName ? name : [stopName(l.agencyName), name].filter(Boolean).join(' ')
}

export function parseJourneys(plan: MotisPlan, [start, end]: [string, string], vague?: 'start' | 'end'): Journey[] {
  const seen = new Set<string>()
  return plan.itineraries.flatMap((it) => {
    const last = it.legs.length - 1
    const legs = it.legs.filter(
      (l, i) => l.mode !== 'WALK' || (l.duration >= WALK_MIN * 60 && ((i === 0 && vague !== 'start') || (i === last && vague !== 'end'))),
    )
    if (!legs.some((l) => l.mode !== 'WALK')) return []
    const froms = legs.map((l, i) =>
      l.from.name === 'START' ? start : located(stopName(l.from.name), i && legs[i - 1].mode !== 'WALK' ? stopName(legs[i - 1].to.name) : start),
    )
    const to = (l: MotisLeg, i: number) => {
      const next = legs[i + 1]
      if (l.to.name === 'END') return end
      // Le même quai garde le même nom des deux côtés.
      return next?.from.name === l.to.name ? froms[i + 1] : located(stopName(l.to.name), next ? stopName(next.from.name) : end)
    }
    const steps = legs.map((l, i) => ({
      mode: MODE.find(([re]) => re.test(l.mode))?.[1] ?? ('autre' as TravelMode),
      from: froms[i],
      to: to(l, i),
      departure: hm(l.startTime),
      arrival: hm(l.endTime),
      detail: l.mode === 'WALK' ? '' : line(l),
    }))
    const [a, b] = [legs[0].startTime, legs[legs.length - 1].endTime]
    const id = `${a}|${b}`
    if (seen.has(id)) return []
    seen.add(id)
    return [{
      id, steps, day: parisDay.format(new Date(a)),
      minutes: Math.round((Date.parse(b) - Date.parse(a)) / 6e4),
      changes: legs.filter((l) => l.mode !== 'WALK').length - 1,
    }]
  })
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Le même jour de semaine, dans une à deux semaines : de quoi se faire une idée. Sans date voulue, un samedi. */
export function similarDay(date: string | null, today = new Date()): string {
  const weekday = date ? dayDate(date, 0).getDay() : 6
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7, 12)
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1)
  return iso(d)
}

export const addDays = (date: string, n: number) => iso(dayDate(date, n))

/** Le service n'a que les horaires déjà publiés, deux à trois mois à l'avance. */
class NotPublished extends Error {}

async function plan(s: Search, date: string, cursor?: string): Promise<MotisPlan> {
  const query = new URLSearchParams({
    fromPlace: `${s.from[1].toFixed(5)},${s.from[0].toFixed(5)}`,
    toPlace: `${s.to[1].toFixed(5)},${s.to[0].toFixed(5)}`,
    time: parisTime(date, s.after),
    numItineraries: '5',
    maxPreTransitTime: '2400',
    maxPostTransitTime: '3600',
    detailedLegs: 'false',
    detailedTransfers: 'false',
    ...(cursor && { pageCursor: cursor }),
  })
  for (const pause of [1500, 4000, 0]) {
    const res = await run(() => fetch(`${API}?${query}`, { signal: AbortSignal.timeout(25000) }))
    if (res.ok) return (await res.json()) as MotisPlan
    if (res.status === 400 && /timetable window/.test(await res.text())) throw new NotPublished()
    if (!pause || (res.status !== 429 && res.status < 500)) throw new HttpError(res.status)
    await wait(pause)
  }
  throw new Error('injoignable')
}

export async function searchJourneys(s: Search, page?: Page): Promise<Results> {
  let date = page?.date ?? s.date
  let found: MotisPlan
  try {
    found = await plan(s, date, page?.cursor)
  } catch (e) {
    if (!(e instanceof NotPublished) || page) throw e
    date = similarDay(s.date)
    found = await plan(s, date)
  }
  // En fin de journée, le service continue sur le lendemain : ce n'est plus le jour demandé.
  const all = parseJourneys(found, s.names, s.vague)
  const journeys = all.filter((j) => j.day === date)
  const cursor = all.length > 0 && journeys.length === all.length ? found.nextPageCursor : undefined
  return { journeys, date, next: cursor ? { cursor, date } : undefined }
}
