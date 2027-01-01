import { describe, expect, it } from 'vitest'
import type { Trip } from '../types'
import { findTrips } from './find'

const trip = (name: string, places: string[] = [], night?: string): Trip => ({
  id: name, name, startDate: null, preference: 'balise', updatedAt: 0, pace: { flat: 4, up: 300, down: 500, rest: 10 },
  waypoints: places.map((p, i) => ({ id: p, lng: 6, lat: 45, mode: 'sentier', autoName: p, ...(i === places.length - 1 && night && { night: { place: night, kind: null, booked: false, notes: '' } }) })),
})
const trips = [trip('Rando Écrins #1', ['Ailefroide', 'Mont Thabor']), trip('Trek Mont Thabor', ['Modane'], 'Refuge du Thabor')]
const names = (q: string) => findTrips(trips, q).map((f) => f.trip.name)

describe('recherche de randos', () => {
  it('donne tout, dans le même ordre, sans rien chercher', () => {
    expect(names('')).toEqual(['Rando Écrins #1', 'Trek Mont Thabor'])
    expect(names('  ')).toHaveLength(2)
  })
  it('ignore accents et majuscules', () => expect(names('ECRINS')).toEqual(['Rando Écrins #1']))
  it('cherche aussi dans les étapes, après les noms, et dit laquelle', () => {
    expect(names('thabor')).toEqual(['Trek Mont Thabor', 'Rando Écrins #1'])
    expect(findTrips(trips, 'ailefr')[0].through).toBe('Ailefroide')
    expect(findTrips(trips, 'refuge')[0].through).toBe('Refuge du Thabor')
  })
  it('veut tous les mots', () => {
    expect(names('thabor modane')).toEqual(['Trek Mont Thabor'])
    expect(names('thabor vercors')).toEqual([])
  })
})
