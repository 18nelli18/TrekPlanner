import type { LngLat, Side, Travel, TravelMode, TravelStep, Trip } from '../types'
import { duration, parseClock } from './format'
import { distance } from './geo'
import { DEFAULT_DEPARTURE, type Day } from './itinerary'
import { label } from './names'
import { fetchJson } from './net'
import { addDays } from './transit'

/** Nom du moyen de transport, et ce qu'il est utile de noter à son sujet. */
export const MODES: Record<TravelMode, { label: string; hint: string }> = {
  train: { label: 'Train', hint: 'Numéro, place, prix' },
  car: { label: 'Bus ou car', hint: 'Ligne, arrêt, prix' },
  navette: { label: 'Navette', hint: 'Ligne, téléphone, prix' },
  voiture: { label: 'Voiture', hint: 'Parking, péage' },
  covoiturage: { label: 'Covoiturage', hint: 'Conducteur, rendez-vous' },
  taxi: { label: 'Taxi', hint: 'Téléphone, prix' },
  tram: { label: 'Tram ou métro', hint: 'Ligne, direction' },
  cable: { label: 'Remontée', hint: 'Horaires, prix' },
  bateau: { label: 'Bateau', hint: 'Compagnie, quai, prix' },
  avion: { label: 'Avion', hint: 'Numéro de vol, terminal' },
  pied: { label: 'À pied', hint: 'Chemin à prendre' },
  autre: { label: 'Autre', hint: 'Détails' },
}
/** Ceux qui circulent à heure fixe : leurs horaires ne valent plus rien dans l'autre sens. */
const TIMED = new Set<TravelMode>(['train', 'car', 'navette', 'tram', 'cable', 'bateau', 'avion'])

export const emptyTravel = (): Travel => ({ apart: false, steps: [], booked: false, notes: '' })

/** Où l'on rentre : au point de départ de l'aller, sauf si un autre lieu est noté. */
export function home(trip: Trip, side: Side): { place: string; at?: LngLat } {
  const own = trip.travel?.[side]
  const from = side === 'back' && own?.place === undefined ? trip.travel?.out : own
  return { place: from?.place ?? '', at: from?.at }
}

/** Début et fin en heures depuis minuit du jour du trajet. Une heure plus petite que la précédente est au lendemain. */
export function span(steps: Pick<TravelStep, 'departure' | 'arrival'>[]): { start: number | null; end: number | null } {
  let last = -Infinity
  const read = (s: string) => {
    if (!s) return null
    let h = parseClock(s)
    while (h < last) h += 24
    return (last = h)
  }
  const hours = steps.flatMap((s) => [read(s.departure), read(s.arrival)])
  return { start: hours[0] ?? null, end: hours.at(-1) ?? null }
}

export const pad = (hours: number) => {
  const min = ((Math.round(hours * 60) % 1440) + 1440) % 1440
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

type Hop = Omit<TravelStep, 'id'>

/** Minutes entre deux heures, par-dessus minuit s'il le faut ; null s'il en manque une. */
export const minutesBetween = (a: string, b: string): number | null =>
  a && b ? Math.round(((parseClock(b) - parseClock(a) + 24) % 24) * 60) : null

/** Nom d'une étape : « Train TGV 9243 », « Bus S50 », « Voiture, 218 km », « À pied ». */
export function hopName(s: Hop): string {
  const name = s.mode === 'car' ? 'Bus' : s.mode === 'tram' ? 'Tram' : MODES[s.mode].label
  return [name, s.detail].filter(Boolean).join(TIMED.has(s.mode) ? ' ' : ', ')
}

/** « Train TER 96500, bus S66 » : les marches ne comptent que s'il n'y a rien d'autre. */
export function summary(steps: Hop[]): string {
  const rides = steps.filter((s) => s.mode !== 'pied')
  return (rides.length ? rides : steps).map(hopName).map((t, i) => (i ? t[0].toLowerCase() + t.slice(1) : t)).join(', ')
}

/** « 4 h 50, 1 changement ». */
export function lasting(steps: Hop[]): string {
  const { start, end } = span(steps)
  const rides = steps.filter((s) => s.mode !== 'pied')
  const changes = rides.length - 1
  return [
    start !== null && end !== null && duration(end - start),
    changes > 0 ? `${changes} changement${changes > 1 ? 's' : ''}` : changes === 0 && TIMED.has(rides[0].mode) && 'direct',
  ].filter(Boolean).join(', ')
}

export type Row =
  | { kind: 'stop'; name: string; arrival: string; departure: string }
  | { kind: 'step'; step: TravelStep; minutes: number | null }
  | { kind: 'change'; minutes: number | null }

/** Sans accents ni majuscules, pour comparer deux noms. */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Le trajet comme une ligne de train : chaque lieu une seule fois, et les changements entre deux quais. */
export function timeline(steps: TravelStep[]): Row[] {
  const rows: Row[] = []
  let stop: Extract<Row, { kind: 'stop' }> | null = null
  for (const s of steps) {
    if (stop && plain(stop.name) === plain(s.from)) stop.departure = s.departure
    else {
      if (stop) rows.push({ kind: 'change', minutes: minutesBetween(stop.arrival, s.departure) })
      rows.push({ kind: 'stop', name: s.from, arrival: '', departure: s.departure })
    }
    stop = { kind: 'stop', name: s.to, arrival: s.arrival, departure: '' }
    rows.push({ kind: 'step', step: s, minutes: minutesBetween(s.departure, s.arrival) }, stop)
  }
  return rows
}

/** « Paris » sans adresse : on ne sait pas d'où l'on part à pied, le trajet commence à la gare. */
export const isTown = (place: string) => !/[,\d]|gare|a[ée]roport/i.test(place)

/** Tout ce que la feuille de route et la fenêtre disent d'un trajet. */
export function travelState(trip: Trip, days: Day[], side: Side) {
  const out = side === 'out'
  const travel = trip.travel?.[side]
  const steps = travel?.steps ?? []
  const end = out ? trip.waypoints[0] : trip.waypoints[trip.waypoints.length - 1]
  const hike: LngLat = [end.lng, end.lat]
  const day = out ? days[0] : days[days.length - 1]
  /** Départ à pied du premier jour, ou arrivée à pied du dernier. */
  const walk = day ? (out ? day.departure : day.arrival) : parseClock(trip.waypoints[0].departure ?? DEFAULT_DEPARTURE)
  const shift = travel?.apart ? (out ? -1 : 1) : 0
  const date = trip.startDate && addDays(trip.startDate, (out ? 0 : days.length - 1) + shift)

  const hours = span(steps)
  const own = out ? hours.end : hours.start
  /** Heure où le trajet touche la rando, comptée depuis minuit du jour de marche. */
  const meet = own === null ? null : own + shift * 24
  const margin = meet === null || day?.pending ? null : out ? walk - meet : meet - walk
  const source = steps.length ? travel?.found?.date : null
  return {
    travel, steps, hike, walk, shift, date, meet, margin,
    base: home(trip, side),
    hikeName: label(end),
    problem: margin !== null && margin < 0 ? (out ? (meet! >= 24 ? 'nuit' : 'tard') : 'tot') : null,
    moved: !!travel?.found && steps.length > 0 && distance(travel.found.hike, hike) > 1000,
    /** Jour des horaires, quand ce n'est pas celui du voyage. */
    other: source && source !== date ? source : null,
  }
}

/**
 * Modifie une étape. Sur la route, la durée est connue : changer une heure décale l'autre.
 * Le lieu où l'on change de véhicule se renomme des deux côtés.
 */
export function editStep(steps: TravelStep[], id: string, patch: Partial<TravelStep>): TravelStep[] {
  const at = steps.findIndex((s) => s.id === id)
  return steps.map((s, i) => {
    if (i === at + 1 && patch.to !== undefined && s.from === steps[at].to) return { ...s, from: patch.to }
    if (i === at - 1 && patch.from !== undefined && s.to === steps[at].from) return { ...s, to: patch.from }
    if (i !== at) return s
    const next = { ...s, ...patch }
    if (patch.mode && patch.mode !== s.mode) delete next.minutes
    if (next.minutes && patch.departure) next.arrival = pad(parseClock(patch.departure) + next.minutes / 60)
    else if (next.minutes && patch.arrival) next.departure = pad(parseClock(patch.arrival) - next.minutes / 60)
    return next
  })
}

/** La voiture garée au départ de la rando, si l'on y est venu avec et que l'arrivée est ailleurs. */
export function parkedCar(trip: Trip): { at: LngLat; away: number } | null {
  const last = trip.travel?.out?.steps.filter((s) => s.mode !== 'pied').at(-1)
  const [a, b] = [trip.waypoints[0], trip.waypoints.at(-1)]
  if (last?.mode !== 'voiture' || !a || !b) return null
  const away = distance([a.lng, a.lat], [b.lng, b.lat])
  return away > 1500 ? { at: [a.lng, a.lat], away } : null
}

/** Rando inversée : l'aller reprend le chemin du retour, et l'inverse. Les horaires et les billets ne valent plus. */
export function reversedTravel(travel: Trip['travel']): Trip['travel'] {
  if (!travel) return travel
  const mirror = (own: Travel | undefined, other: Travel | undefined): Travel | undefined =>
    (own || other) && {
      ...(own ?? emptyTravel()),
      booked: false,
      found: undefined,
      steps: (other?.steps ?? [])
        .map((s) => ({ ...s, from: s.to, to: s.from, departure: '', arrival: '', detail: TIMED.has(s.mode) ? '' : s.detail }))
        .reverse(),
    }
  return { out: mirror(travel.out, travel.back), back: mirror(travel.back, travel.out) }
}

/** Trajet en voiture par le calcul de l'IGN, hors bouchons. `gap` : ce qui reste entre la route et le lieu demandé. */
export async function drive(from: LngLat, to: LngLat, hike: LngLat): Promise<{ minutes: number; metres: number; gap: number }> {
  const r = await fetchJson<{ distance: number; duration: number; start: string; end: string }>(
    'https://data.geopf.fr/navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=fastest&getSteps=false' +
      `&distanceUnit=meter&timeUnit=minute&geometryFormat=polyline&start=${from.join(',')}&end=${to.join(',')}`,
  )
  const road = (hike === to ? r.end : r.start).split(',').map(Number) as LngLat
  return { minutes: Math.round(r.duration / 5) * 5, metres: r.distance, gap: distance(road, hike) }
}
