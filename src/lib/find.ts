import type { Trip } from '../types'
import { plain } from './travel'

export interface Found {
  trip: Trip
  /** Le lieu qui répond à la recherche, quand ce n'est pas le nom de la rando. */
  through?: string
}

/** Randos dont le nom, une étape ou une nuit contient tous les mots cherchés, sans regarder les accents. */
export function findTrips(trips: Trip[], query: string): Found[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const has = (text: string) => words.every((w) => plain(text).includes(w))
  const out: Found[] = []
  for (const trip of trips) {
    if (has(trip.name)) {
      out.push({ trip })
      continue
    }
    const places = trip.waypoints.flatMap((w) => [w.name, w.night?.place, w.autoName]).filter((p): p is string => !!p)
    const through = places.find(has)
    if (through) out.push({ trip, through })
    // Un mot dans le nom, l'autre dans une étape : « thabor modane ».
    else if (has([trip.name, ...places].join(' '))) out.push({ trip })
  }
  // Les noms d'abord, chaque groupe gardant son ordre.
  return [...out.filter((f) => !f.through), ...out.filter((f) => f.through)]
}
