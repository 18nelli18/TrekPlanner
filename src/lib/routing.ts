import type { LegMode, LngLat, Leg, LegState, Preference, WayStats } from '../types'
import { densify, distance, simplify } from './geo'
import { kvGet, kvSet } from './kv'
import { fetchJson, queue, retry, wait } from './net'

const STEP_M = 40
/** Au-delà, un point est dit à l'écart du chemin. */
const ASIDE_M = 60
/** Hors de France, l'IGN part du chemin français le plus proche : au-delà de cet écart, sa réponse n'a plus de sens. */
const ASTRAY_M = 1500
const KEY = 'leg2:'
/** Tronçons enregistrés avant que l'on distingue les bouts hors sentier. */
const OLD_KEY = 'leg1:'
/** Chemins IGN pris faute de réponse de BRouter. */
const SPARE_KEY = 'secours:'
const NO_DATA = -9999

const ignQueue = queue(4)
const altiQueue = queue(3)
// brouter.de est un service bénévole : une seule requête à la fois.
const brouterQueue = queue(1)

const r5 = (n: number) => n.toFixed(5)

export function legKey(a: LngLat, b: LngLat, mode: LegMode, pref: Preference): string {
  const how = mode === 'sentier' ? pref : mode
  return `${KEY}${how}:${r5(a[0])},${r5(a[1])};${r5(b[0])},${r5(b[1])}`
}

/** Altitudes RGE ALTI (IGN). Renvoie null hors couverture. */
export async function elevations(points: LngLat[]): Promise<(number | null)[]> {
  const out: (number | null)[] = []
  for (let i = 0; i < points.length; i += 3000) {
    const part = points.slice(i, i + 3000)
    const body = JSON.stringify({
      resource: 'ign_rge_alti_wld',
      lon: part.map((p) => p[0].toFixed(6)).join('|'),
      lat: part.map((p) => p[1].toFixed(6)).join('|'),
      delimiter: '|',
      indent: 'false',
      zonly: 'true',
    })
    const res = await retry(() =>
      altiQueue(() =>
        fetchJson<{ elevations: number[] }>(
          'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json',
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body },
        ),
      ),
    )
    out.push(...res.elevations.map((z) => (z <= NO_DATA ? null : z)))
  }
  return out
}

/** Comble les trous par interpolation entre les altitudes connues. */
export function fillGaps(ele: (number | null)[]): number[] {
  const known = ele.flatMap((z, i) => (z === null ? [] : [i]))
  if (!known.length) return ele.map(() => 0)
  let k = 0
  return ele.map((z, i) => {
    if (z !== null) return z
    while (k < known.length - 1 && known[k + 1] < i) k++
    const a = known[k]
    const b = known[Math.min(k + 1, known.length - 1)]
    if (i <= a || a === b) return ele[i < a ? a : b]!
    return ele[a]! + ((ele[b]! - ele[a]!) * (i - a)) / (b - a)
  })
}

/** Relie le chemin aux points demandés. S'ils sont à l'écart, on y va tout droit : cela compte dans la marche. */
export function attach(raw: LngLat[], from: LngLat, to: LngLat): { coords: LngLat[]; trail: [number, number] } {
  const path = densify(simplify(raw, 3), STEP_M)
  const [first, last] = [path[0], path[path.length - 1]]
  const head = distance(from, first) > ASIDE_M ? densify([from, first], STEP_M).slice(0, -1) : []
  const tail = distance(last, to) > ASIDE_M ? densify([last, to], STEP_M).slice(1) : []
  return { coords: [...head, ...path, ...tail], trail: [head.length, head.length + path.length - 1] }
}

async function dress(raw: LngLat[], from: LngLat, to: LngLat, engine: Leg['engine'], ways?: WayStats): Promise<Leg> {
  const { coords, trail } = attach(raw, from, to)
  return { coords, ele: fillGaps(await elevations(coords)), engine, ways, trail }
}

async function viaIgn(a: LngLat, b: LngLat): Promise<Leg> {
  const url =
    'https://data.geopf.fr/navigation/itineraire?resource=bdtopo-osrm&profile=pedestrian&optimization=shortest' +
    `&geometryFormat=geojson&getSteps=false&start=${a.join(',')}&end=${b.join(',')}`
  const res = await ignQueue(() => fetchJson<{ geometry: { coordinates: LngLat[] } }>(url))
  const line = res.geometry.coordinates
  if (line.length < 2) throw new Error('vide')
  if (distance(a, line[0]) > ASTRAY_M || distance(line[line.length - 1], b) > ASTRAY_M) throw new Error('hors du réseau IGN')
  return dress(line, a, b, 'ign')
}

const SAC: Record<string, keyof WayStats['sac']> = {
  hiking: 'T1',
  mountain_hiking: 'T2',
  demanding_mountain_hiking: 'T3',
  alpine_hiking: 'T4',
  demanding_alpine_hiking: 'T5',
  difficult_alpine_hiking: 'T6',
}

/** Répartit la longueur du tronçon par type de voie, d'après les balises OSM renvoyées par BRouter. */
export function readWays(messages: string[][]): WayStats {
  const [head, ...rows] = messages
  const iDist = head.indexOf('Distance')
  const iTags = head.indexOf('WayTags')
  const stats: WayStats = { sentier: 0, piste: 0, route: 0, sac: {} }
  for (const row of rows) {
    const m = Number(row[iDist]) || 0
    const tags = Object.fromEntries(row[iTags].split(' ').map((t) => t.split('=') as [string, string]))
    const h = tags.highway ?? ''
    if (/^(path|footway|steps|bridleway|via_ferrata)$/.test(h)) stats.sentier += m
    else if (h === 'track') stats.piste += m
    else stats.route += m
    const sac = SAC[tags.sac_scale ?? '']
    if (sac) stats.sac[sac] = (stats.sac[sac] ?? 0) + m
  }
  return stats
}

interface BrouterResponse {
  features: { geometry: { coordinates: number[][] }; properties: { messages?: string[][] } }[]
}

async function viaBrouter(a: LngLat, b: LngLat, wanted: () => boolean): Promise<Leg | null> {
  const url =
    `https://brouter.de/brouter?lonlats=${a.join(',')}%7C${b.join(',')}` +
    '&profile=hiking-mountain&alternativeidx=0&format=geojson'
  return brouterQueue(async () => {
    for (let attempt = 0; ; attempt++) {
      if (!wanted()) return null
      try {
        const res = await fetchJson<BrouterResponse>(url, {}, 30000)
        const f = res.features[0]
        const line = f.geometry.coordinates.map((c) => [c[0], c[1]] as LngLat)
        if (line.length < 2) throw new Error('vide')
        return await dress(line, a, b, 'balise', f.properties.messages ? readWays(f.properties.messages) : undefined)
      } catch (e) {
        if (attempt >= 1) throw e
        await wait(1500)
      }
    }
  })
}

/** Tronçon déjà calculé, relu dans le navigateur. */
export const knownLeg = async (key: string): Promise<Leg | undefined> =>
  (await kvGet<Leg>(key)) ?? (await kvGet<Leg>(key.replace(KEY, OLD_KEY))) ?? kvGet<Leg>(SPARE_KEY + key)

/** Garde un tronçon reçu avec une fiche, sans toucher à ceux que l'on a déjà. */
export async function adoptLeg(key: string, leg: Leg, pref: Preference) {
  // Un chemin IGN n'est qu'un secours quand on veut suivre le balisage : BRouter sera redemandé.
  const at = leg.engine === 'ign' && pref === 'balise' ? SPARE_KEY + key : key
  if (!(await kvGet<Leg>(at))) await kvSet(at, leg)
}

/**
 * Calcule un tronçon. `emit` peut être appelé deux fois : d'abord avec le chemin IGN (0,2 s),
 * puis avec l'itinéraire balisé (quelques secondes).
 */
export async function computeLeg(
  key: string,
  a: LngLat,
  b: LngLat,
  mode: LegMode,
  pref: Preference,
  emit: (s: LegState) => void,
  wanted: () => boolean,
): Promise<void> {
  if (mode === 'transport') return emit({ status: 'ready', leg: { coords: [a, b], ele: [0, 0], engine: 'direct' } })
  const cached = await kvGet<Leg>(key)
  if (cached) return emit({ status: 'ready', leg: cached })
  emit({ status: 'loading' })

  const done = (leg: Leg) => {
    void kvSet(key, leg)
    emit({ status: 'ready', leg })
  }

  if (mode === 'direct') {
    try {
      return done(await dress([a, b], a, b, 'direct'))
    } catch {
      return emit({ status: 'failed' })
    }
  }

  const ign = viaIgn(a, b).catch(() => null).then((leg) => leg ?? kvGet<Leg>(SPARE_KEY + key)).then((leg) => leg ?? null)
  if (pref === 'court') {
    const leg = await ign
    if (leg) return done(leg)
    const other = await viaBrouter(a, b, wanted).catch(() => null)
    return emit(other ? { status: 'ready', leg: other } : { status: 'failed' })
  }

  const old = await kvGet<Leg>(key.replace(KEY, OLD_KEY))
  // Un ancien tronçon balisé vaut mieux que le chemin IGN, en attendant ou si BRouter ne répond pas.
  const spare = old ? Promise.resolve(old) : ign
  let settled = false
  void spare.then((leg) => {
    if (leg && !settled) emit({ status: 'loading', leg })
  })
  const best = await viaBrouter(a, b, wanted).catch(() => null)
  settled = true
  if (best) return done(best)
  if (!wanted()) return
  const fallback = await spare
  // Gardé à part : il resservira sans réseau, et l'itinéraire balisé sera redemandé la prochaine fois.
  if (fallback) void kvSet(SPARE_KEY + key, fallback)
  emit(fallback ? { status: 'ready', leg: fallback } : { status: 'failed' })
}
