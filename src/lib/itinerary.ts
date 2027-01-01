import type { Leg, LegState, LngLat, Trip, Waypoint, WayStats } from '../types'
import { legKey } from './routing'
import { ascent, cumulative, cumulativeHours, smooth } from './profile'
import { parseClock } from './format'

export const DAY_COLORS = ['#ffe500', '#ff5fa8', '#35c4f0', '#ff9a2e', '#a98bff']
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length]
export const DEFAULT_DEPARTURE = '08:30'

export interface LegView {
  key: string
  /** Index du point d'arrivée dans trip.waypoints. */
  to: number
  mode: Waypoint['mode']
  state: LegState | undefined
}

export interface Stop {
  waypoint: Waypoint
  /** Index dans trip.waypoints. */
  index: number
  d: number
  /** Heures de marche depuis le départ du jour. */
  t: number
}

export interface Day {
  index: number
  color: string
  start: Waypoint
  end: Waypoint
  startIndex: number
  endIndex: number
  legs: LegView[]
  stops: Stop[]
  coords: LngLat[]
  ele: number[]
  d: number[]
  t: number[]
  distance: number
  up: number
  down: number
  hours: number
  high: number
  low: number
  /** Le tracé des sentiers balisés est encore en calcul. */
  pending: boolean
  failed: boolean
  ways: WayStats | null
  /** Mètres en ligne droite, sans chemin connu. */
  off: number
  departure: number
  arrival: number
}

export interface Itinerary {
  days: Day[]
  distance: number
  up: number
  down: number
  hours: number
  pending: boolean
}

export function legViews(trip: Trip, legs: Record<string, LegState>): LegView[] {
  return trip.waypoints.slice(1).map((w, i) => {
    const a = trip.waypoints[i]
    const key = legKey([a.lng, a.lat], [w.lng, w.lat], w.mode, trip.preference)
    return { key, to: i + 1, mode: w.mode, state: legs[key] }
  })
}

/** Longueur hors sentier d'un tronçon : tout s'il est tracé tout droit, sinon les bouts qui rejoignent les points. */
function offTrail(leg: Leg, d: number[]): number {
  const all = d[d.length - 1]
  if (leg.engine === 'direct') return all
  return leg.trail ? d[leg.trail[0]] + all - d[leg.trail[1]] : 0
}

function sumWays(list: Leg[]): WayStats | null {
  list = list.filter((l) => l.engine !== 'direct')
  const known = list.filter((l) => l.ways)
  // On n'affiche une répartition que si elle couvre toute la journée.
  if (!known.length || known.length < list.length) return null
  const total: WayStats = { sentier: 0, piste: 0, route: 0, sac: {} }
  for (const { ways } of known) {
    total.sentier += ways!.sentier
    total.piste += ways!.piste
    total.route += ways!.route
    for (const [k, v] of Object.entries(ways!.sac) as [keyof WayStats['sac'], number][])
      total.sac[k] = (total.sac[k] ?? 0) + v
  }
  return total
}

function buildDay(trip: Trip, views: LegView[], index: number, from: number, to: number): Day {
  const wps = trip.waypoints
  const legs = views.slice(from, to)
  const coords: LngLat[] = []
  const raw: number[] = []
  const marks: { index: number; at: number }[] = [{ index: from, at: 0 }]
  // Distance cumulée recalculée par morceaux : un trajet en car ne compte pas dans la marche.
  const d: number[] = []
  let offset = 0
  let off = 0
  for (const v of legs) {
    const leg = v.state?.leg
    if (leg && v.mode !== 'transport') {
      const local = cumulative(leg.coords)
      for (let i = 0; i < leg.coords.length; i++) {
        coords.push(leg.coords[i])
        raw.push(leg.ele[i])
        d.push(offset + local[i])
      }
      offset += local[local.length - 1]
      off += offTrail(leg, local)
    }
    marks.push({ index: v.to, at: Math.max(0, d.length - 1) })
  }
  const ele = smooth(d, raw)
  const t = cumulativeHours(d, ele, trip.pace)
  const { up, down } = ascent(ele)
  const hours = t[t.length - 1] ?? 0
  const departure = parseClock(wps[from].departure ?? DEFAULT_DEPARTURE)
  const walked = legs.flatMap((v) => (v.mode === 'transport' || !v.state?.leg ? [] : [v.state.leg]))
  return {
    index,
    color: dayColor(index),
    start: wps[from],
    end: wps[to],
    startIndex: from,
    endIndex: to,
    legs,
    stops: marks.map((m) => ({ waypoint: wps[m.index], index: m.index, d: d[m.at] ?? 0, t: t[m.at] ?? 0 })),
    coords,
    ele,
    d,
    t,
    distance: offset,
    up,
    down,
    hours,
    high: ele.reduce((a, b) => Math.max(a, b), -Infinity),
    low: ele.reduce((a, b) => Math.min(a, b), Infinity),
    pending: legs.some((v) => !v.state || v.state.status === 'loading'),
    failed: legs.some((v) => v.state?.status === 'failed'),
    ways: sumWays(walked),
    off,
    departure,
    arrival: departure + withRest(hours, trip.pace.rest),
  }
}

export const withRest = (hours: number, restMinutes: number) => hours * (1 + restMinutes / 60)

export function buildItinerary(trip: Trip, legs: Record<string, LegState>): Itinerary {
  const views = legViews(trip, legs)
  const wps = trip.waypoints
  const days: Day[] = []
  let from = 0
  for (let i = 1; i < wps.length; i++) {
    if (wps[i].night || i === wps.length - 1) {
      days.push(buildDay(trip, views, days.length, from, i))
      from = i
    }
  }
  const sum = (f: (d: Day) => number) => days.reduce((a, d) => a + f(d), 0)
  return {
    days,
    distance: sum((d) => d.distance),
    up: sum((d) => d.up),
    down: sum((d) => d.down),
    hours: sum((d) => d.hours),
    pending: days.some((d) => d.pending),
  }
}

/**
 * La même rando dans l'autre sens. Les nuits et les notes restent à leur place, avec le repas du soir
 * et le petit déjeuner pris là ; les heures de départ suivent le numéro du jour, pas le lieu.
 */
export function reversed(wps: Waypoint[]): Waypoint[] {
  const starts = (list: Waypoint[]) => list.flatMap((w, i) => (i === 0 || (w.night && i < list.length - 1) ? [i] : []))
  const hours = starts(wps).map((i) => wps[i].departure)
  const back = wps
    // Le mode dit comment on rejoint un point : dans l'autre sens, c'est celui du tronçon suivant.
    .map((w, i) => ({ ...w, mode: wps[i + 1]?.mode ?? wps[0].mode }))
    .reverse()
  const meals = starts(wps).map((i) => wps[i].meals)
  const end = meals.length - 1
  starts(wps).forEach((i) => Object.assign(back[wps.length - 1 - i], { departure: undefined, meals: undefined }))
  starts(back).forEach((i, day) => {
    back[i].departure = hours[day]
    // Le premier petit déjeuner et le dernier repas du soir ne sont pris dans aucune étape : ils ne bougent pas.
    const breakfast = meals[day && end + 1 - day]?.breakfast
    const dinner = meals[day === end ? end : end - 1 - day]?.dinner
    if (breakfast || dinner) back[i].meals = { breakfast, dinner }
  })
  return back
}

/** Où dessiner un point : sur le chemin s'il en est tout proche, sinon là où il a été posé. */
export function displayPosition(trip: Trip, legs: Record<string, LegState>, i: number): LngLat {
  const views = legViews(trip, legs)
  const before = views[i - 1]
  const after = views[i]
  if (before && before.mode !== 'transport' && before.state?.leg) return before.state.leg.coords.at(-1)!
  if (after && after.mode !== 'transport' && after.state?.leg) return after.state.leg.coords[0]
  return [trip.waypoints[i].lng, trip.waypoints[i].lat]
}
