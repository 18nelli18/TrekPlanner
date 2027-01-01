import { describe, expect, it } from 'vitest'
import type { LegState, LngLat, Trip } from '../types'
import { densify, distance, nearestOnLine, simplify } from './geo'
import { ascent, cumulative, cumulativeHours, indexAtDistance, smooth, walkingHours } from './profile'
import { attach, fillGaps, legKey, readWays } from './routing'
import { buildItinerary } from './itinerary'
import { clock, duration } from './format'
import { toGpx } from './gpx'

const pace = { flat: 4, up: 300, down: 500, rest: 10 }

describe('géométrie', () => {
  it('mesure Chamonix - Les Houches à environ 7 km', () => {
    expect(distance([6.8694, 45.9237], [6.7983, 45.8909])).toBeGreaterThan(6400)
    expect(distance([6.8694, 45.9237], [6.7983, 45.8909])).toBeLessThan(6800)
  })
  it('densifie sans changer la longueur', () => {
    const line: LngLat[] = [[6, 45], [6.01, 45.01]]
    const dense = densify(line, 40)
    const d = cumulative(dense)
    expect(d.at(-1)).toBeCloseTo(distance(line[0], line[1]), 0)
    expect(Math.max(...d.slice(1).map((x, i) => x - d[i]))).toBeLessThanOrEqual(40.01)
  })
  it('simplifie une ligne droite mais garde un vrai coude', () => {
    expect(simplify([[6, 45], [6.005, 45], [6.01, 45]], 3)).toHaveLength(2)
    expect(simplify([[6, 45], [6.005, 45.005], [6.01, 45]], 3)).toHaveLength(3)
  })
  it('projette un point sur le bon segment', () => {
    const n = nearestOnLine([6.015, 45.001], [[6, 45], [6.01, 45], [6.02, 45]])!
    expect(n.index).toBe(1)
    expect(n.t).toBeCloseTo(0.5, 1)
    expect(n.distance).toBeCloseTo(111, 0)
  })
})

describe('dénivelé', () => {
  it('compte une montée puis une descente', () => {
    expect(ascent([1000, 1200, 1500, 1300])).toEqual({ up: 500, down: 200 })
  })
  it('ignore le bruit sous le seuil', () => {
    const noisy = Array.from({ length: 200 }, (_, i) => 1000 + (i % 2) * 3)
    expect(ascent(noisy)).toEqual({ up: 0, down: 0 })
  })
  it('garde le total sur une montée bruitée', () => {
    const ele = Array.from({ length: 101 }, (_, i) => 1000 + i * 5 + (i % 2) * 3)
    const { up, down } = ascent(ele)
    expect(up).toBeGreaterThan(490)
    expect(up).toBeLessThan(510)
    expect(down).toBeLessThan(5)
  })
  it('respecte dénivelé net = montée - descente à un seuil près', () => {
    const ele = Array.from({ length: 300 }, (_, i) => 1500 + 200 * Math.sin(i / 20) + i)
    const { up, down } = ascent(ele)
    expect(Math.abs(up - down - (ele.at(-1)! - ele[0]))).toBeLessThan(5)
  })
  it('lisse sans déplacer les extrémités', () => {
    const d = [0, 40, 80, 120, 160]
    const s = smooth(d, [100, 130, 90, 140, 200])
    expect(s[0]).toBe(100)
    expect(s[4]).toBe(200)
  })
})

describe('temps de marche', () => {
  it('4 km à plat font 1 h', () => expect(walkingHours(4000, 0, 0, pace)).toBeCloseTo(1))
  it('suit la norme DIN 33466 : 6 km et 900 m de montée font 3 h 45', () =>
    expect(walkingHours(6000, 900, 0, pace)).toBeCloseTo(3.75))
  it('cumule de façon croissante et cohérente avec la formule sur pente régulière', () => {
    const d = Array.from({ length: 151 }, (_, i) => i * 40)
    const ele = d.map((x) => 1000 + x * 0.15)
    const t = cumulativeHours(d, ele, pace)
    expect(t.every((x, i) => i === 0 || x >= t[i - 1])).toBe(true)
    expect(t.at(-1)).toBeCloseTo(3.75, 1)
  })
  it('écrit les durées et les heures en français', () => {
    expect(duration(5.68)).toBe('5\u00a0h\u00a040')
    expect(duration(0.5)).toBe('30\u00a0min')
    expect(duration(2)).toBe('2\u00a0h')
    expect(clock(15.25)).toBe('15:15')
    expect(clock(16.97)).toBe('17:00')
    expect(clock(25)).toBe('01:00 (+1 j)')
  })
})

describe('itinéraire', () => {
  const wp = (id: string, lng: number, extra = {}) => ({ id, lng, lat: 45, mode: 'sentier' as const, ...extra })
  const night = { place: 'Refuge <A>', kind: 'refuge' as const, booked: true, notes: 'Code & clé' }
  const trip: Trip = {
    id: 't', name: 'Test', startDate: null, pace, preference: 'balise', updatedAt: 0,
    waypoints: [wp('a', 6), wp('b', 6.02, { night }), wp('c', 6.03, { mode: 'transport' }), wp('d', 6.05)],
  }
  const legs: Record<string, LegState> = {}
  for (let i = 1; i < trip.waypoints.length; i++) {
    const [a, b] = [trip.waypoints[i - 1], trip.waypoints[i]]
    const coords = densify([[a.lng, 45], [b.lng, 45]], 40)
    legs[legKey([a.lng, 45], [b.lng, 45], b.mode, 'balise')] = {
      status: 'ready',
      leg: { coords, ele: coords.map((_, k) => 1000 + k * 5), engine: 'balise' },
    }
  }
  const it0 = buildItinerary(trip, legs)

  it('coupe les jours aux nuits', () => {
    expect(it0.days).toHaveLength(2)
    expect(it0.days[0].end.id).toBe('b')
    expect(it0.days[1].start.id).toBe('b')
  })
  it('ne compte pas le trajet en transport', () => {
    expect(it0.days[1].distance).toBeCloseTo(distance([6.03, 45], [6.05, 45]), 0)
    expect(it0.distance).toBeCloseTo(it0.days[0].distance + it0.days[1].distance)
  })
  it('ajoute les pauses à l’heure d’arrivée', () => {
    const d = it0.days[0]
    expect(d.arrival).toBeCloseTo(8.5 + d.hours * (70 / 60))
  })
  it('compte à part les bouts hors sentier', () => {
    const [from, to]: LngLat[] = [[6, 45], [6.02, 45.003]]
    const { coords, trail } = attach([[6, 45.0001], [6.02, 45]], from, to)
    // Départ à 11 m du chemin : on s'y accroche. Arrivée à 330 m : ligne droite.
    expect(trail[0]).toBe(0)
    expect(coords[trail[1]]).toEqual([6.02, 45])
    expect(coords.at(-1)).toEqual(to)
    const two: Trip = { ...trip, waypoints: [wp('a', 6), { ...wp('b', 6.02), lat: 45.003 }] }
    const key = legKey(from, to, 'sentier', 'balise')
    const leg = { coords, trail, ele: coords.map(() => 1000), engine: 'balise' as const }
    const day = buildItinerary(two, { [key]: { status: 'ready', leg } }).days[0]
    expect(day.off).toBeCloseTo(distance([6.02, 45], to), 0)
    expect(day.distance).toBeGreaterThan(day.off + 1500)
    const straight = buildItinerary(two, { [key]: { status: 'ready', leg: { ...leg, engine: 'direct' } } }).days[0]
    expect(straight.off).toBeCloseTo(straight.distance)
    expect(it0.days[0].off).toBe(0)
  })
  it('reste « en calcul » tant qu’un tronçon manque', () => {
    expect(it0.pending).toBe(false)
    expect(buildItinerary(trip, {}).pending).toBe(true)
  })
  it('exporte un GPX valide avec une trace par jour', () => {
    const gpx = toGpx(trip, it0)
    expect(gpx.match(/<trk>/g)).toHaveLength(2)
    expect(gpx).toContain('Nuit 1 : Refuge &lt;A&gt;')
    expect(gpx).toContain('Code &amp; clé')
  })
})

describe('lecture des réponses', () => {
  it('comble les altitudes manquantes', () => {
    expect(fillGaps([null, 100, null, 200, null])).toEqual([100, 100, 150, 200, 200])
    expect(fillGaps([null, null])).toEqual([0, 0])
  })
  it('classe les voies OSM', () => {
    const s = readWays([
      ['Distance', 'WayTags'],
      ['100', 'highway=path sac_scale=alpine_hiking'],
      ['50', 'highway=track surface=gravel'],
      ['30', 'highway=residential'],
    ])
    expect(s).toEqual({ sentier: 100, piste: 50, route: 30, sac: { T4: 100 } })
  })
  it('trouve l’index le plus proche d’une distance', () => {
    expect(indexAtDistance([0, 40, 80], 55)).toBe(1)
    expect(indexAtDistance([0, 40, 80], 65)).toBe(2)
    expect(indexAtDistance([0, 40, 80], 999)).toBe(2)
  })
})
