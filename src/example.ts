import type { Trip } from './types'
import { uid } from './store'

/** Trois jours sur le balcon des Aiguilles Rouges, de gare à gare. */
export function exampleTrip(): Trip {
  const url = (id: number) => `https://www.refuges.info/point/${id}/`
  return {
    id: uid(),
    name: 'Balcon des Aiguilles Rouges',
    startDate: null,
    pace: { flat: 4, up: 300, down: 500, rest: 10 },
    preference: 'balise',
    updatedAt: Date.now(),
    waypoints: [
      { id: uid(), lng: 6.7979, lat: 45.8905, name: 'Gare des Houches', mode: 'sentier' },
      {
        id: uid(), lng: 6.82962, lat: 45.92217, name: 'Refuge de Bellachat', mode: 'sentier',
        night: { place: 'Refuge de Bellachat', kind: 'refuge', booked: false, notes: '', url: url(311) },
      },
      { id: uid(), lng: 6.8376, lat: 45.9338, name: 'Le Brévent', mode: 'sentier' },
      {
        id: uid(), lng: 6.8919, lat: 45.9817, name: 'Refuge du Lac Blanc', mode: 'sentier',
        night: { place: 'Refuge du Lac Blanc', kind: 'refuge', booked: false, notes: '', url: url(357) },
      },
      { id: uid(), lng: 6.9236, lat: 46.0036, name: 'Col des Montets', mode: 'sentier' },
      { id: uid(), lng: 6.9329, lat: 46.0337, name: 'Gare de Vallorcine', mode: 'sentier' },
    ],
  }
}
