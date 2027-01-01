import { create } from 'zustand'
import type { LegState, LngLat, Trip } from '../types'
import { bounds } from './geo'
import { legViews } from './itinerary'
import { kvGet, kvSet } from './kv'
import { HttpError, queue, retry, wait } from './net'
import { loadRefuges } from './refuges'
import { computeLeg } from './routing'
import { corridor, MAPS, PLAN, tileUrl } from './tiles'

/**
 * Rando gardée dans le navigateur : son tracé, le Plan IGN autour et les refuges.
 * Pas la TOP 25 : la licence des données SCAN de l'IGN interdit aux applications gratuites de l'enregistrer.
 */
interface Saved {
  /** Le tracé au moment du téléchargement : s'il a changé depuis, la carte est à compléter. */
  route: string
  tiles: string[]
  bytes: number
  complete: boolean
}
interface Job {
  done: number
  total: number
  bytes: number
}
interface State {
  saved: Record<string, Saved>
  jobs: Record<string, Job>
  errors: Record<string, string>
  /** L'appli s'ouvre sans réseau, et pas seulement ses cartes. Inconnu tant que le navigateur n'a pas répondu. */
  opens?: boolean
}

const KEY = 'hors-ligne'

/** Les navigateurs réservent ces outils aux adresses sûres : https, ou l'ordinateur lui-même. */
export const canSave = typeof caches !== 'undefined'

export const useOffline = create<State>(() => ({ saved: {}, jobs: {}, errors: {} }))

export const routeOf = (t: Trip) => legViews(t, {}).map((v) => v.key).join('|')

const running = new Map<string, AbortController>()
const CANCEL = 'annulé'
/** Une erreur dont le texte s'adresse à la personne. */
class Explained extends Error {}

const without = <T>(o: Record<string, T>, id: string) => {
  const { [id]: _, ...rest } = o
  return rest
}

/** Relit avant d'écrire : un autre onglet a pu enregistrer entre-temps. */
async function keep(id: string, entry: Saved | null) {
  const all = (await kvGet<Record<string, Saved>>(KEY)) ?? {}
  const saved = entry ? { ...all, [id]: entry } : without(all, id)
  await kvSet(KEY, saved)
  useOffline.setState({ saved })
}

/** Efface les tuiles dont plus aucune rando n'a besoin. */
async function prune() {
  const wanted = new Set(Object.values(useOffline.getState().saved).flatMap((s) => s.tiles.map((t) => tileUrl(PLAN, t))))
  const cache = await caches.open(MAPS)
  await Promise.all((await cache.keys()).filter((r) => !wanted.has(r.url)).map((r) => cache.delete(r)))
}

export async function loadSaved() {
  if (canSave) useOffline.setState({ saved: (await kvGet<Record<string, Saved>>(KEY)) ?? {} })
}

/** Garde l'appli elle-même dans le navigateur (src/sw.js). Pas en développement : elle y resterait figée. */
export async function keepApp() {
  if (!import.meta.env.PROD) return
  try {
    await navigator.serviceWorker.register('sw.js')
    await navigator.serviceWorker.ready
    useOffline.setState({ opens: true })
  } catch {
    useOffline.setState({ opens: false })
  }
}

/** Les lignes à pied de la rando, calculées au besoin. Elles restent dans le navigateur. */
async function linesOf(trip: Trip, signal: AbortSignal): Promise<LngLat[][]> {
  const lines: LngLat[][] = []
  for (const v of legViews(trip, {})) {
    signal.throwIfAborted()
    const [a, b] = [trip.waypoints[v.to - 1], trip.waypoints[v.to]]
    let last: LegState | undefined
    await computeLeg(v.key, [a.lng, a.lat], [b.lng, b.lat], v.mode, trip.preference, (s) => (last = s), () => !signal.aborted)
    signal.throwIfAborted()
    if (!last?.leg) throw new Explained("Le tracé n'a pas pu être calculé.")
    // Un trajet en car n'a pas besoin de carte, ses deux arrêts si.
    lines.push(...(v.mode === 'transport' ? [[a], [b]].map(([w]): LngLat[] => [[w.lng, w.lat]]) : [last.leg.coords]))
  }
  return lines
}

/** Range une tuile et renvoie son poids. Rien hors de la zone couverte par l'IGN. */
async function fetchTile(cache: Cache, id: string, signal: AbortSignal): Promise<number> {
  const url = tileUrl(PLAN, id)
  const old = await cache.match(url)
  if (old) return (await old.blob()).size
  const get = () =>
    retry(async () => {
      const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) })
      if (!res.ok) throw new HttpError(res.status)
      return res
    })
  try {
    // Une coupure d'une seconde ne doit pas arrêter tout le téléchargement.
    const res = await get().catch(async (e) => {
      if (e instanceof HttpError || signal.aborted) throw e
      await wait(1500)
      return get()
    })
    const copy = res.clone()
    await cache.put(url, res)
    return (await copy.blob()).size
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 400)) return 0
    throw e
  }
}

export async function saveTrip(trip: Trip) {
  const { id } = trip
  if (running.has(id)) return
  const abort = new AbortController()
  const { signal } = abort
  running.set(id, abort)
  const show = (job: Job) => useOffline.setState((s) => ({ jobs: { ...s.jobs, [id]: job } }))
  useOffline.setState((s) => ({ errors: without(s.errors, id) }))
  show({ done: 0, total: 0, bytes: 0 })
  const before = useOffline.getState().saved[id] ?? null
  try {
    // Demande au navigateur de ne pas faire de place en effaçant ces cartes.
    await navigator.storage?.persist?.().catch(() => false)

    const lines = await linesOf(trip, signal)
    const tiles = corridor(lines)
    const entry: Saved = { route: routeOf(trip), tiles, bytes: 0, complete: false }
    await keep(id, entry)
    const [[w, s], [e, n]] = bounds(lines.flat())!
    await loadRefuges([w, s, e, n]).catch(() => {})

    const cache = await caches.open(MAPS)
    const run = queue(8)
    let [done, bytes] = [0, 0]
    show({ done, total: tiles.length, bytes })
    await Promise.all(
      tiles.map((t) =>
        run(async () => {
          signal.throwIfAborted()
          // En deux temps : « bytes += await » oublierait les tuiles arrivées entre-temps.
          const size = await fetchTile(cache, t, signal)
          bytes += size
          show({ done: ++done, total: tiles.length, bytes })
        }).catch((e) => {
          // La première erreur arrête les autres : inutile d'en demander des centaines sans réseau.
          abort.abort(e)
          throw e
        }),
      ),
    )
    await keep(id, { ...entry, bytes, complete: true })
    await prune()
  } catch (e) {
    if (signal.reason === CANCEL) {
      await keep(id, before)
      await prune()
    } else {
      const full = e instanceof DOMException && e.name === 'QuotaExceededError'
      const text = full ? 'Plus assez de place dans ce navigateur.' : e instanceof Explained ? e.message : 'Téléchargement interrompu.'
      useOffline.setState((s) => ({ errors: { ...s.errors, [id]: text } }))
    }
  } finally {
    running.delete(id)
    useOffline.setState((s) => ({ jobs: without(s.jobs, id) }))
  }
}

/** Arrête le téléchargement et remet ce qu'il y avait avant. */
export const cancelSave = (id: string) => running.get(id)?.abort(CANCEL)

export async function removeSaved(id: string) {
  cancelSave(id)
  useOffline.setState((s) => ({ errors: without(s.errors, id) }))
  if (!canSave) return
  await keep(id, null)
  await prune()
}
