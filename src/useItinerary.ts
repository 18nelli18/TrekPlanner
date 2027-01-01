import type { LegState, Trip } from './types'
import { buildItinerary, type Itinerary } from './lib/itinerary'
import { useStore } from './store'

// La carte, le panneau et le profil lisent le même calcul : on le garde en mémoire une fois pour tous.
let last: { trip: Trip; legs: Record<string, LegState>; result: Itinerary } | null = null

export function useItinerary(): Itinerary {
  const trip = useStore((s) => s.trip)
  const legs = useStore((s) => s.legs)
  if (!last || last.trip !== trip || last.legs !== legs) last = { trip, legs, result: buildItinerary(trip, legs) }
  return last.result
}
