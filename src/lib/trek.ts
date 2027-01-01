import type { Leg, LegMode, LegState, LngLat, Night, NightKind, Pace, Side, Travel, TravelMode, Trip, Waypoint } from '../types'
import { legViews } from './itinerary'

/**
 * Fiche .trek : une rando entière dans un fichier, à rouvrir depuis ce site par n'importe qui.
 * C'est du JSON. Le tracé calculé part avec, pour s'afficher tout de suite et à l'identique.
 */
const FORMAT = 'trek'
const VERSION = 1

/** Une erreur dont le texte s'adresse à la personne. */
export class TrekError extends Error {}

const BROKEN = 'Ce fichier est abîmé ou incomplet.'

/** « Trek Mont Thabor » devient « trek-mont-thabor ». */
export const fileName = (trip: Trip) =>
  trip.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'rando'

/** Le voyage dit souvent où l'on habite : il ne part que si on le demande. */
export const hasTravel = (trip: Trip) => Object.values(trip.travel ?? {}).some((t) => t.steps.length || t.place || t.notes.trim())

const round = (x: number, digits: number) => Number(x.toFixed(digits))

export function toTrek(trip: Trip, legs: Record<string, LegState>, withTravel: boolean): string {
  const { name, startDate, pace, preference, waypoints, travel } = trip
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    trip: { name, startDate, pace, preference, waypoints: waypoints.map(({ id: _, ...w }) => w), ...(withTravel && { travel }) },
    // Un tronçon par point après le premier ; sans tracé connu, il sera recalculé à l'ouverture.
    legs: legViews(trip, legs).map(({ state }) => {
      const leg = state?.status === 'ready' ? state.leg : undefined
      if (!leg) return null
      const { coords, ele, ...rest } = leg
      return { ...rest, line: coords.map(([lng, lat], i) => [round(lng, 6), round(lat, 6), round(ele[i], 1)]) }
    }),
  })
}

/* Lecture. Le fichier vient de n'importe où : on ne garde que les champs connus, chacun vérifié. */

type Raw = Record<string, unknown>
const LEGS: LegMode[] = ['sentier', 'direct', 'transport']
const NIGHTS: NightKind[] = ['refuge', 'gite', 'cabane', 'bivouac', 'camping', 'hotel', 'autre']
const MODES: TravelMode[] = ['train', 'car', 'tram', 'navette', 'cable', 'voiture', 'covoiturage', 'taxi', 'bateau', 'avion', 'pied', 'autre']
const ENGINES: Leg['engine'][] = ['balise', 'ign', 'direct']
const MOST = { waypoints: 1000, points: 100_000, steps: 60, text: 5000 }

const isObject = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x)
const object = (x: unknown): Raw => {
  if (!isObject(x)) throw new TrekError(BROKEN)
  return x
}
const list = (x: unknown, most: number): unknown[] => {
  if (!Array.isArray(x) || x.length > most) throw new TrekError(BROKEN)
  return x
}
const number = (x: unknown, min: number, max: number): number => {
  if (typeof x !== 'number' || !(x >= min && x <= max)) throw new TrekError(BROKEN)
  return x
}
const text = (x: unknown) => (typeof x === 'string' ? x.slice(0, MOST.text) : '')
const some = (x: unknown) => text(x) || undefined
const among = <T extends string>(x: unknown, all: T[]): T | undefined => all.find((v) => v === x)
const hour = (x: unknown) => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : undefined)
const date = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null)
/** Une adresse web, et rien d'autre : un lien « javascript: » s'exécuterait au clic. */
const web = (x: unknown) => (typeof x === 'string' && /^https?:\/\//i.test(x) ? x.slice(0, 500) : undefined)
const place = (x: unknown): LngLat => {
  const [lng, lat] = list(x, 3)
  return [number(lng, -180, 180), number(lat, -85, 85)]
}

function readNight(x: Raw): Night {
  return { place: text(x.place), kind: among(x.kind, NIGHTS) ?? null, booked: x.booked === true, notes: text(x.notes), url: web(x.url) }
}

function readWaypoint(x: unknown, id: () => string): Waypoint {
  const w = object(x)
  const [lng, lat] = place([w.lng, w.lat])
  const meals = isObject(w.meals) ? { breakfast: some(w.meals.breakfast), dinner: some(w.meals.dinner) } : undefined
  return {
    id: id(), lng, lat, mode: among(w.mode, LEGS) ?? 'sentier', name: some(w.name), autoName: some(w.autoName), via: w.via === true || undefined,
    night: isObject(w.night) ? readNight(w.night) : undefined, departure: hour(w.departure), meals: meals?.breakfast || meals?.dinner ? meals : undefined,
  }
}

function readPace(x: unknown): Pace {
  const p = object(x)
  return { flat: number(p.flat, 0.5, 15), up: number(p.up, 50, 3000), down: number(p.down, 50, 4000), rest: number(p.rest, 0, 120) }
}

function readTravel(x: unknown, id: () => string): Travel | undefined {
  if (!isObject(x)) return
  const found = isObject(x.found) ? { date: date(x.found.date), hike: place(x.found.hike) } : undefined
  return {
    // Absent au retour, ce lieu veut dire « comme à l'aller » : le laisser absent.
    place: typeof x.place === 'string' ? text(x.place) : undefined, at: x.at ? place(x.at) : undefined,
    apart: x.apart === true, booked: x.booked === true, notes: text(x.notes), found,
    steps: list(x.steps, MOST.steps).map(object).map((s) => ({
      id: id(), mode: among(s.mode, MODES) ?? 'autre', from: text(s.from), to: text(s.to), departure: hour(s.departure) ?? '', arrival: hour(s.arrival) ?? '',
      detail: text(s.detail), minutes: typeof s.minutes === 'number' && s.minutes >= 0 ? s.minutes : undefined,
    })),
  }
}

/** Le tracé, ou rien s'il n'est pas utilisable : il se recalcule. */
function readLeg(x: unknown): Leg | null {
  if (!isObject(x)) return null
  const engine = among(x.engine, ENGINES)
  const line = list(x.line, MOST.points)
  if (!engine || line.length < 2) return null
  const leg: Leg = { engine, coords: line.map(place), ele: line.map((p) => number((p as unknown[])[2], -500, 9000)) }
  if (Array.isArray(x.trail)) {
    const [from, to] = x.trail as number[]
    if (Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from <= to && to < line.length) leg.trail = [from, to]
  }
  if (isObject(x.ways)) {
    const metres = (v: unknown) => number(v, 0, 1e7)
    const sac = Object.entries(isObject(x.ways.sac) ? x.ways.sac : {}).filter(([k]) => /^T[1-6]$/.test(k)).map(([k, v]) => [k, metres(v)])
    leg.ways = { sentier: metres(x.ways.sentier), piste: metres(x.ways.piste), route: metres(x.ways.route), sac: Object.fromEntries(sac) }
  }
  return leg
}

/** La rando, sous de nouveaux identifiants, et ses tronçons rangés comme l'appli les cherche. */
export function fromTrek(content: string, id: () => string): { trip: Trip; legs: Record<string, Leg> } {
  let file: unknown
  try {
    file = JSON.parse(content)
  } catch {
    /* pas du JSON : même réponse que pour un JSON quelconque */
  }
  if (!isObject(file) || file.format !== FORMAT) throw new TrekError("Ce fichier n'est pas une fiche .trek.")
  if (typeof file.version !== 'number' || file.version > VERSION) throw new TrekError('Cette fiche vient d\'une version plus récente de TrekPlanner. Rechargez la page, puis réessayez.')
  const t = object(file.trip)
  const travel: Partial<Record<Side, Travel>> = isObject(t.travel) ? { out: readTravel(t.travel.out, id), back: readTravel(t.travel.back, id) } : {}
  const trip: Trip = {
    id: id(), name: text(t.name).slice(0, 200) || 'Rando partagée', startDate: date(t.startDate), pace: readPace(t.pace),
    preference: among(t.preference, ['balise', 'court']) ?? 'balise', waypoints: list(t.waypoints, MOST.waypoints).map((w) => readWaypoint(w, id)),
    updatedAt: Date.now(), ...((travel.out || travel.back) && { travel }),
  }
  const lines = Array.isArray(file.legs) ? file.legs : []
  const legs: Record<string, Leg> = {}
  legViews(trip, {}).forEach(({ key }, i) => {
    const leg = readLeg(lines[i])
    if (leg) legs[key] = leg
  })
  return { trip, legs }
}
