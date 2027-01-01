import { describe, expect, it } from 'vitest'
import type { LngLat } from '../types'
import type { Day } from './itinerary'
import { bestSwing, buildFlight, clearance, moment, offset } from './flight'
import { distance } from './geo'
import { cumulative } from './profile'

const day = (index: number, coords: LngLat[], ele = coords.map(() => 1000)) => {
  const d = cumulative(coords)
  return { index, coords, ele, d, distance: d[d.length - 1] } as Day
}
/** Chemin régulier d'un point à l'autre. */
const line = (a: LngLat, b: LngLat, n = 60): LngLat[] => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
const A: LngLat = [6, 45]
const B: LngLat = [6, 45.05]
const C: LngLat = [6.07, 45.05]

describe('survol du tracé', () => {
  const two = buildFlight([day(0, line(A, B)), day(1, line(B, C))])!

  it("parcourt les jours à la suite, du départ à l'arrivée", () => {
    expect(distance(moment(two, 0).at, A)).toBeLessThan(1)
    expect(distance(moment(two, two.total).at, C)).toBeLessThan(1)
    const first = two.days[1].from
    expect(moment(two, first - 100).day.index).toBe(0)
    expect(moment(two, first + 100).day.index).toBe(1)
    expect(moment(two, first + 100).i).toBeLessThan(3)
    for (let m = 0; m < two.total; m += 300) expect(distance(moment(two, m).at, moment(two, m + 300).at)).toBeLessThan(301)
  })

  it('regarde dans le sens de la marche et tourne sans à-coup', () => {
    expect(moment(two, 500).bearing).toBeCloseTo(0, 0)
    expect(moment(two, two.total - 300).bearing).toBeCloseTo(90, -1)
    for (let m = 0; m < two.total; m += 100) expect(Math.abs(moment(two, m + 100).bearing - moment(two, m).bearing)).toBeLessThan(12)
  })

  it('ne fait pas un tour complet en passant par le sud', () => {
    const south = buildFlight([day(0, [...line([6, 45.05], [6.01, 45], 60), ...line([6.01, 45], [6, 44.95], 60).slice(1)])])!
    const all = south.bearing
    expect(Math.max(...all) - Math.min(...all)).toBeLessThan(40)
  })

  it('reste calme dans les lacets', () => {
    const zigzag: LngLat[] = Array.from({ length: 200 }, (_, i) => [6 + (i % 2 ? 0.0012 : 0), 45 + i * 0.0002])
    const { bearing } = buildFlight([day(0, zigzag)])!
    const spread = (a: number[]) => Math.max(...a) - Math.min(...a)
    // Aux deux bouts, il y a moins de chemin pour juger de la direction.
    expect(spread(bearing)).toBeLessThan(35)
    expect(spread(bearing.slice(bearing.length * 0.15, bearing.length * 0.85))).toBeLessThan(6)
  })

  it('ne saute ni au départ ni à l\'arrivée', () => {
    // Un crochet à chaque bout.
    const hook = buildFlight([day(0, [...line([6.01, 45], A, 10), ...line(A, B).slice(1), ...line(B, [6.01, 45.05], 10).slice(1)])])!
    const n = hook.bearing.length - 1
    for (const j of [0, 1, n - 2, n - 1]) {
      expect(Math.abs(hook.bearing[j + 1] - hook.bearing[j])).toBeLessThan(2)
      expect(distance(hook.aim[j], hook.aim[j + 1])).toBeLessThan(hook.step * 1.5)
    }
  })

  it("n'a rien à survoler sans tracé", () => {
    expect(buildFlight([])).toBeNull()
    expect(buildFlight([day(0, [A, A])])).toBeNull()
  })

  it('place la caméra à la bonne distance', () => {
    expect(distance(A, offset(A, 135, 2000))).toBeCloseTo(2000, -1)
    expect(offset(A, 90, 1000)[1]).toBeCloseTo(45)
  })

  it('monte quand une crête cache la personne', () => {
    expect(clearance(500, 1000, 1000, () => 1000, 50)).toBe(500)
    expect(clearance(500, 1000, 1000, () => null, 50)).toBe(500)
    expect(clearance(500, 1000, 1000, (s) => (s === 0.45 ? 1450 : 1000), 50)).toBeCloseTo(1050)
  })

  it("s'écarte côté vallée plutôt que de monter, et n'hésite pas", () => {
    // Un éperon à gauche, la vallée à droite.
    const flank = (swing: number) => (swing >= 35 ? 500 : 1500)
    expect(bestSwing(500, 0, flank)).toEqual({ swing: 35, height: 500 })
    expect(bestSwing(500, 0, () => 500).swing).toBe(0)
    // À peine mieux en face : on reste où l'on est.
    expect(bestSwing(500, 35, (s) => (s === 35 ? 620 : s === -35 ? 600 : 1500)).swing).toBe(35)
    expect(bestSwing(500, 0, () => 9000).height).toBe(1400)
  })
})
