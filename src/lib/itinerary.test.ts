import { describe, expect, it } from 'vitest'
import type { Waypoint } from '../types'
import { reversed } from './itinerary'

const night = (place: string) => ({ place, kind: null, booked: true, notes: `code ${place}` })
const trek: Waypoint[] = [
  { id: 'a', lng: 1, lat: 1, mode: 'sentier', departure: '07:00' },
  { id: 'b', lng: 2, lat: 1, mode: 'transport' },
  { id: 'c', lng: 3, lat: 1, mode: 'sentier', night: night('C'), departure: '09:15' },
  { id: 'd', lng: 4, lat: 1, mode: 'direct', night: night('D') },
  { id: 'e', lng: 5, lat: 1, mode: 'sentier' },
]

describe('rando inversée', () => {
  const back = reversed(trek)
  it("échange départ et arrivée, sans toucher à l'original", () => {
    expect(back.map((w) => w.id)).toEqual(['e', 'd', 'c', 'b', 'a'])
    expect(trek[0].id).toBe('a')
    expect(trek[0].departure).toBe('07:00')
  })
  it('garde le mode de chaque tronçon', () => {
    const legs = (l: Waypoint[]) => l.slice(1).map((w, i) => [[l[i].id, w.id].sort().join(''), w.mode])
    expect(legs(back).reverse()).toEqual(legs(trek))
  })
  it('laisse les nuits à leur lieu et les heures à leur jour', () => {
    expect(back.map((w) => w.night?.notes)).toEqual([undefined, 'code D', 'code C', undefined, undefined])
    expect(back.map((w) => w.departure)).toEqual(['07:00', '09:15', undefined, undefined, undefined])
  })
  it('laisse à leur étape le repas du soir et le petit déjeuner qui suit', () => {
    const plan = { a: { breakfast: 'maison', dinner: 'soir C' }, c: { breakfast: 'matin C', dinner: 'soir D' }, d: { breakfast: 'matin D', dinner: 'pizza' } }
    const fed = trek.map((w) => ({ ...w, meals: plan[w.id as 'a'] }))
    const r = reversed(fed)
    expect(r.map((w) => w.meals)).toEqual([
      { breakfast: 'maison', dinner: 'soir D' }, { breakfast: 'matin D', dinner: 'soir C' }, { breakfast: 'matin C', dinner: 'pizza' }, undefined, undefined,
    ])
    expect(reversed(r)).toEqual(fed)
    const one = [trek[0], trek[4]].map((w, i) => (i ? w : { ...w, meals: plan.a }))
    expect(reversed(one).map((w) => w.meals)).toEqual([plan.a, undefined])
  })
  it("revient à l'identique après deux inversions, même avec une nuit à l'arrivée", () => {
    expect(reversed(back)).toEqual(trek)
    const open = trek.map((w) => (w.id === 'e' ? { ...w, night: night('E') } : w))
    expect(reversed(reversed(open))).toEqual(open)
  })
})
