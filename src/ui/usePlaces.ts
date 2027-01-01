import { useEffect, useState } from 'react'
import { searchPlaces, type Place } from '../lib/names'

/** Lieux qui répondent à ce qui est tapé. `places` vaut null tant qu'il n'y a rien à montrer. */
export function usePlaces(text: string) {
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const q = text.trim()
    setFailed(false)
    if (q.length < 3) return setPlaces(null)
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      searchPlaces(q, ctl.signal).then(setPlaces, () => {
        if (!ctl.signal.aborted) setFailed(true)
      })
    }, 220)
    return () => {
      ctl.abort()
      clearTimeout(timer)
    }
  }, [text])
  return { places, failed, clear: () => setPlaces(null) }
}
