import { useEffect, useState } from 'react'
import type { LegState, Trip } from '../types'
import { buildItinerary, legViews, type Day } from '../lib/itinerary'
import { knownLeg } from '../lib/routing'
import { useStore } from '../store'

export interface DrawnTrip {
  trip: Trip
  legs: Record<string, LegState>
  days: Day[]
}

const done = new WeakMap<Trip, DrawnTrip>()
const NONE: DrawnTrip[] = []

/** Relit les tracés gardés dans le navigateur, sans rien redemander aux serveurs. */
async function read(trip: Trip): Promise<DrawnTrip> {
  const old = done.get(trip)
  if (old) return old
  const legs: Record<string, LegState> = {}
  const views = legViews(trip, legs)
  await Promise.all(
    views.map(async (v) => {
      const leg = v.mode === 'transport' ? null : await knownLeg(v.key)
      if (leg) legs[v.key] = { status: 'ready', leg }
    }),
  )
  const drawn = { trip, legs, days: buildItinerary(trip, legs).days }
  // Un tronçon qui manque sera peut-être calculé plus tard : on le recherchera.
  if (views.every((v) => v.mode === 'transport' || legs[v.key])) done.set(trip, drawn)
  return drawn
}

/** Menu « Mes randos » : toutes les randos de la liste, sauf celle qui est ouverte et déjà en mémoire. */
export function useOtherTrips(): DrawnTrip[] {
  const listing = useStore((s) => s.listing)
  const trips = useStore((s) => s.trips)
  const current = useStore((s) => s.trip.id)
  const [drawn, setDrawn] = useState(NONE)
  useEffect(() => {
    if (!listing) return setDrawn(NONE)
    let live = true
    void Promise.all(trips.filter((t) => t.id !== current && t.waypoints.length > 1).map(read)).then((all) => live && setDrawn(all))
    return () => {
      live = false
    }
  }, [listing, trips, current])
  return drawn
}
