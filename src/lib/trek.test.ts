import { describe, expect, it } from 'vitest'
import type { Leg, LegState, Trip } from '../types'
import { legViews } from './itinerary'
import { fileName, fromTrek, hasTravel, toTrek } from './trek'

const trip: Trip = {
  id: 'a', name: 'Tour du Thabor, été', startDate: '2027-07-30', preference: 'balise', updatedAt: 1,
  pace: { flat: 3.5, up: 250, down: 500, rest: 10 },
  waypoints: [
    { id: 'w1', lng: 6.6531234567, lat: 45.1701, mode: 'sentier', name: 'Valfréjus', departure: '09:00', meals: { breakfast: 'Café' } },
    { id: 'w2', lng: 6.6, lat: 45.13, mode: 'sentier', night: { place: 'Refuge du Thabor', kind: 'refuge', booked: true, notes: 'Code 12', url: 'https://www.refuges.info/point/1/' } },
    { id: 'w3', lng: 6.55, lat: 45.1, mode: 'sentier' },
  ],
  travel: { out: { place: '1 rue des Lilas, Lyon', at: [4.8, 45.7], apart: false, booked: false, notes: '', steps: [{ id: 's', mode: 'train', from: 'Lyon', to: 'Modane', departure: '08:00', arrival: '11:00', detail: 'TER' }] } },
}
const leg: Leg = { engine: 'balise', coords: [[6.65312, 45.1701], [6.62, 45.15], [6.6, 45.13]], ele: [1550, 2100.5, 2500], trail: [0, 2], ways: { sentier: 900, piste: 100, route: 0, sac: { T2: 900 } } }
const legs: Record<string, LegState> = { [legViews(trip, {})[0].key]: { status: 'ready', leg } }
let n = 0
const id = () => `n${n++}`
const open = (content: string) => fromTrek(content, id)
/** La fiche, retouchée à la main. */
const altered = (change: (file: any) => void) => {
  const file = JSON.parse(toTrek(trip, legs, true))
  change(file)
  return JSON.stringify(file)
}

describe('fiche .trek', () => {
  it('rouvre la rando à l\'identique, sous de nouveaux identifiants', () => {
    const { trip: copy, legs: lines } = open(toTrek(trip, legs, true))
    const bare = (t: Trip) => JSON.parse(JSON.stringify({ ...t, updatedAt: 0 }, (k, v) => (k === 'id' ? undefined : v)))
    expect(bare(copy)).toEqual(bare(trip))
    expect(copy.id).not.toBe(trip.id)
    expect(new Set(copy.waypoints.map((w) => w.id)).size).toBe(3)
    expect(lines).toEqual({ [legViews(copy, {})[0].key]: leg })
  })

  it("n'emporte le voyage, donc l'adresse, que si on le demande", () => {
    expect(hasTravel(trip)).toBe(true)
    expect(toTrek(trip, legs, false)).not.toMatch(/Lilas|Lyon|TER/)
    expect(open(toTrek(trip, legs, false)).trip.travel).toBeUndefined()
  })

  it('refuse un autre fichier, une version plus récente ou une fiche abîmée', () => {
    expect(() => open('<gpx></gpx>')).toThrow("n'est pas une fiche")
    expect(() => open('{"a":1}')).toThrow("n'est pas une fiche")
    expect(() => open(altered((f) => (f.version = 2)))).toThrow('plus récente')
    expect(() => open(altered((f) => (f.trip.waypoints[0].lat = 'x')))).toThrow('abîmé')
    expect(() => open(altered((f) => delete f.trip.waypoints))).toThrow('abîmé')
    expect(() => open(altered((f) => (f.trip.pace.flat = 0)))).toThrow('abîmé')
  })

  it('écarte ce qui pourrait nuire ou ne veut rien dire', () => {
    const { trip: t, legs: l } = open(altered((f) => {
      f.trip.waypoints[1].night.url = 'javascript:alert(1)'
      f.trip.waypoints[1].night.kind = 'chateau'
      f.trip.waypoints[0].departure = '99:99'
      f.trip.waypoints[0].surprise = 'x'
      f.trip.startDate = 'demain'
      f.legs[0].trail = [0, 40]
    }))
    expect(t.waypoints[1].night).toMatchObject({ url: undefined, kind: null, place: 'Refuge du Thabor' })
    expect(t.waypoints[0].departure).toBeUndefined()
    expect(t.waypoints[0]).not.toHaveProperty('surprise')
    expect(t.startDate).toBeNull()
    expect(Object.values(l)[0].trail).toBeUndefined()
  })

  it('nomme le fichier d\'après la rando', () => {
    expect(fileName(trip)).toBe('tour-du-thabor-ete')
    expect(fileName({ ...trip, name: '!!' })).toBe('rando')
  })
})
