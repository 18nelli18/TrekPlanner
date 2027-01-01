import type { LngLat } from '../types'
import { distance } from './geo'
import { kvGet, kvSet } from './kv'
import { properName } from './names'
import { fetchJson, queue, wait } from './net'
import { tilesFor, type Bbox } from './tiles'
import { stopName } from './transit'

/** Gares et arrêts, réunis de trois sources : l'IGN, les horaires publiés (Transitous) et OpenStreetMap (Overpass). */
export type StopKind = 'train' | 'car' | 'cable' | 'bateau'

export interface Stop {
  id: string
  lng: number
  lat: number
  name: string
  kind: StopKind
  type: string
  network: string
  /** Gares et pôles : visibles de plus loin que les simples arrêts. */
  major: boolean
  /** Importance d'une gare, de 0 à 1 : en vue large, la plus grande passe devant. */
  rank?: number
}

export const STOP_KINDS: { id: StopKind; label: string }[] = [
  { id: 'train', label: 'Trains et trams' },
  { id: 'car', label: 'Cars, bus, navettes' },
  { id: 'cable', label: 'Téléphériques' },
  { id: 'bateau', label: 'Bateaux' },
]

const MAIN = 'https://overpass-api.de/api/interpreter'
const MIRROR = 'https://overpass.kumi.systems/api/interpreter'
/** Sans réponse au bout de ce délai, on demande aussi au miroir. */
const PATIENCE = 6000

interface OsmElement {
  type: string
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  geometry?: { lat: number; lon: number }[]
  tags?: Record<string, string>
}

async function ask(url: string, query: string, signal?: AbortSignal): Promise<OsmElement[]> {
  const body = new URLSearchParams({ data: query })
  const res = await fetchJson<{ elements: OsmElement[]; remark?: string }>(url, { method: 'POST', body, signal }, 30000)
  // Une requête interrompue répond 200 avec une remarque : ce n'est pas une zone vide.
  if (res.remark && /error|timed out/i.test(res.remark)) throw new Error(res.remark)
  return res.elements
}

/** Le premier serveur qui répond l'emporte. Si aucun n'y arrive, une dernière chance après une pause. */
async function overpass(query: string): Promise<OsmElement[]> {
  const stop = new AbortController()
  const main = ask(MAIN, query, stop.signal)
  const answered = Promise.race([main.then(() => true, () => false), wait(PATIENCE).then(() => false)])
  try {
    return await Promise.any([main, answered.then((ok) => (ok ? main : ask(MIRROR, query, stop.signal)))])
  } catch {
    await wait(3000)
    return ask(MAIN, query)
  } finally {
    stop.abort()
  }
}

function classify(t: Record<string, string>): Pick<Stop, 'kind' | 'type' | 'major'> | null {
  if (t.railway === 'tram_stop') return { kind: 'train', type: 'Arrêt de tram', major: false }
  if (t.railway === 'station' || t.railway === 'halt') {
    if (t.station === 'subway') return { kind: 'train', type: 'Station de métro', major: false }
    if (t.station === 'funicular') return { kind: 'cable', type: 'Funiculaire', major: true }
    return { kind: 'train', type: t.railway === 'halt' ? 'Halte ferroviaire' : 'Gare', major: true }
  }
  if (t.amenity === 'bus_station') return { kind: 'car', type: 'Gare routière', major: true }
  if (t.amenity === 'ferry_terminal') return { kind: 'bateau', type: 'Embarcadère', major: true }
  if (t.highway === 'bus_stop') {
    const shuttle = /navette/i.test(`${t.name} ${t.network} ${t.operator} ${t.description}`)
    return { kind: 'car', type: shuttle ? 'Arrêt de navette' : 'Arrêt de bus', major: false }
  }
  return null
}

const CABLE: Record<string, string> = { cable_car: 'Téléphérique', gondola: 'Télécabine', mixed_lift: 'Télémix' }

export function parseStops(elements: OsmElement[]): Stop[] {
  const out: Stop[] = []
  for (const e of elements) {
    const t = e.tags ?? {}
    if (t.disused === 'yes' || t.abandoned === 'yes' || /ligne de service/i.test(t.name ?? '')) continue
    if (e.geometry && CABLE[t.aerialway]) {
      const ends = [e.geometry[0], e.geometry[e.geometry.length - 1]]
      ends.forEach((p, i) =>
        out.push({
          id: `w${e.id}-${i}`, lng: p.lon, lat: p.lat, kind: 'cable', major: true,
          name: t.name || CABLE[t.aerialway], type: CABLE[t.aerialway], network: t.operator ?? '',
        }),
      )
      continue
    }
    const c = classify(t)
    const lat = e.lat ?? e.center?.lat
    const lng = e.lon ?? e.center?.lon
    if (!c || lat === undefined || lng === undefined) continue
    out.push({ id: `${e.type[0]}${e.id}`, lng, lat, name: t.name || c.type, network: t.network || t.operator || '', ...c })
  }
  return merge(out)
}

/** Les deux quais d'un même arrêt, ou une gare décrite deux fois, ne font qu'un point. */
function merge(stops: Stop[]): Stop[] {
  const kept: Stop[] = []
  const byName = new Map<string, Stop[]>()
  for (const s of [...stops].sort((a, b) => Number(b.major) - Number(a.major))) {
    const key = `${s.kind}|${s.name.toLowerCase()}`
    const same = byName.get(key) ?? []
    if (same.some((o) => distance([o.lng, o.lat], [s.lng, s.lat]) < 250)) continue
    same.push(s)
    byName.set(key, same)
    kept.push(s)
  }
  return kept
}

const BDTOPO: [RegExp, StopKind, string, boolean][] = [
  [/^gare voyageurs/i, 'train', 'Gare', true],
  [/^gare routi/i, 'car', 'Gare routière', true],
  [/^gare t[ée]l[ée]ph/i, 'cable', 'Téléphérique', true],
  [/^gare maritime/i, 'bateau', 'Gare maritime', true],
  [/^station de tram/i, 'train', 'Arrêt de tram', false],
  [/^arr[êe]t voyageurs/i, 'train', 'Arrêt voyageurs', true],
]

interface BdTopoFeature {
  geometry: { coordinates: unknown }
  properties: { cleabs: string; nature: string; toponyme: string | null; etat_de_l_objet: string }
}

const BDTOPO_URL =
  'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=BDTOPO_V3:equipement_de_transport' +
  '&outputFormat=application/json&srsName=EPSG:4326'

async function fromBdTopo(b: Bbox, filter = `&count=2000&bbox=${b.join(',')},EPSG:4326`): Promise<Stop[]> {
  const res = await fetchJson<{ features: BdTopoFeature[] }>(BDTOPO_URL + filter)
  return merge(
    res.features.flatMap((f) => {
      const rule = BDTOPO.find(([re]) => re.test(f.properties.nature))
      if (!rule || f.properties.etat_de_l_objet !== 'En service') return []
      let c = f.geometry.coordinates as unknown[]
      while (Array.isArray((c[0] as unknown[])[0])) c = c[0] as unknown[]
      const ring = (Array.isArray(c[0]) ? c : [c]) as number[][]
      const mean = (k: number) => ring.reduce((s, p) => s + p[k], 0) / ring.length
      return [{
        id: f.properties.cleabs, lng: mean(0), lat: mean(1), kind: rule[1], type: rule[2], major: rule[3],
        name: f.properties.toponyme ?? rule[2], network: '',
      }]
    }),
  )
}

const MODES: [RegExp, StopKind, string, boolean][] = [
  [/RAIL|METRO|SUBURBAN/, 'train', 'Gare', true],
  [/SUBWAY/, 'train', 'Station de métro', false],
  [/TRAM/, 'train', 'Arrêt de tram', false],
  [/FUNICULAR/, 'cable', 'Funiculaire', true],
  [/CABLE_CAR|LIFT/, 'cable', 'Téléphérique', true],
  [/FERRY/, 'bateau', 'Embarcadère', true],
  [/BUS|COACH/, 'car', 'Arrêt de bus', false],
  [/ODM/, 'car', 'Arrêt sur réservation', false],
]

interface MotisStop { name: string; stopId: string; lat: number; lon: number; modes?: string[]; importance?: number }

/** Certains transporteurs écrivent tout en capitales. */
const calm = (name: string) => (name === name.toUpperCase() ? properName(name.toLowerCase()) : name)

export const parseServed = (stops: MotisStop[]): Stop[] =>
  merge(
    stops.flatMap((s) => {
      const rule = MODES.find(([re]) => re.test((s.modes ?? []).join()))
      if (!rule) return []
      return [{ id: s.stopId, lng: s.lon, lat: s.lat, name: calm(s.name), kind: rule[1], type: rule[2], major: rule[3], network: '', rank: s.importance }]
    }),
  )

const timetables = queue(2)
/** Les arrêts où passe vraiment un train, un car ou une navette aux horaires publiés. */
const fromTimetables = async (b: Bbox, api = 'v1', filter = ''): Promise<Stop[]> =>
  parseServed(await timetables(() => fetchJson<MotisStop[]>(
    `https://api.transitous.org/api/${api}/map/stops?min=${b[1].toFixed(5)},${b[0].toFixed(5)}&max=${b[3].toFixed(5)},${b[2].toFixed(5)}${filter}`,
  )))

const osm = queue(2)
const fromOsm = (b: Bbox): Promise<Stop[]> => {
  const box = [b[1], b[0], b[3], b[2]].map((n) => n.toFixed(5)).join(',')
  return osm(async () => parseStops(await overpass(
    `[out:json][timeout:18][bbox:${box}];` +
      '(nwr[railway~"^(station|halt|tram_stop)$"];nwr[amenity~"^(bus_station|ferry_terminal)$"];node[highway=bus_stop];);out center tags;' +
      'way[aerialway~"^(cable_car|gondola|mixed_lift)$"];out tags geom;',
  )))
}

/** Un même lieu est décrit un peu différemment d'une source à l'autre : à cette distance, en mètres, c'est le même. */
const SAME = { major: 250, minor: 45 }
const CELL = 0.004

/** Ajoute à la première liste ce que les suivantes ont en plus. */
export function combine(sources: Stop[][]): Stop[] {
  const grid = new Map<string, Stop[]>()
  const cell = (s: Stop, dx = 0, dy = 0) => `${s.kind}|${Math.floor(s.lng / CELL) + dx}|${Math.floor(s.lat / CELL) + dy}`
  return sources.flatMap((list) => {
    const more = list.filter((s) => {
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const o of grid.get(cell(s, dx, dy)) ?? [])
            if (o.major === s.major && distance([o.lng, o.lat], [s.lng, s.lat]) < (s.major ? SAME.major : SAME.minor)) return false
      return true
    })
    // Une source ne s'élague qu'avec les précédentes : ses propres arrêts voisins sont bien distincts.
    for (const s of more) grid.set(cell(s), [...(grid.get(cell(s)) ?? []), s])
    return more
  })
}

type Source = 'ign' | 'horaires' | 'osm'
const SOURCES: Record<Source, { key: string; load: (b: Bbox) => Promise<Stop[]> }> = {
  ign: { key: 'stops-ign:', load: fromBdTopo },
  horaires: { key: 'stops-horaires:', load: fromTimetables },
  osm: { key: 'stops2:', load: fromOsm },
}

/** Tout arrêt vu pendant la visite, pour que sa fiche reste lisible même s'il a été remplacé depuis. */
const seen = new Map<string, Stop>()
const tiles = new Map<string, Partial<Record<Source, Stop[]>> & { list: Stop[] }>()
const failedAt = new Map<string, number>()
const pending = new Map<string, Promise<void>>()
const watchers = new Set<() => void>()
const MONTH = 30 * 864e5
/** Après un échec, on laisse souffler les serveurs avant de redemander la même tuile. */
const REST = 60_000

/** L'IGN ne connaît que les gares et OpenStreetMap peut manquer sans gêner : ce sont les horaires, ou lui, qui font la liste. */
const enough = (id: string) => !!(tiles.get(id)?.horaires ?? tiles.get(id)?.osm)

const named = (s: Stop) => s.name !== s.type

async function loadTile(id: string, b: Bbox): Promise<void> {
  // Les gares déjà vues de plus loin restent affichées en attendant le détail.
  const tile = tiles.get(id) ?? { list: [...stations.values()].filter((s) => s.lng >= b[0] && s.lng <= b[2] && s.lat >= b[1] && s.lat <= b[3]) }
  tiles.set(id, tile)
  await Promise.allSettled(
    (Object.keys(SOURCES) as Source[]).filter((name) => !tile[name]).map(async (name) => {
      const { key, load } = SOURCES[name]
      let list = await kvGet<Stop[]>(key + id, MONTH)
      if (!list) {
        list = await load(b)
        void kvSet(key + id, list)
      }
      tile[name] = list
      const ign = tile.ign ?? []
      tile.list = combine([ign.filter(named), tile.horaires ?? [], tile.osm ?? [], ign.filter((s) => !named(s))])
      for (const s of tile.list) seen.set(s.id, s)
      watchers.forEach((tell) => tell())
    }),
  )
  if (!enough(id)) failedAt.set(id, Date.now())
}

const shown = () => [...new Map([...tiles.values()].flatMap((t) => t.list).map((s) => [s.id, s])).values()]

/** Donne ce qui est connu au fil des réponses. Échoue s'il manque les arrêts d'une partie de la zone. */
export async function loadStops(bbox: Bbox, onPart: (soFar: Stop[]) => void): Promise<Stop[]> {
  const tell = () => onPart(shown())
  watchers.add(tell)
  try {
    const wanted = tilesFor(bbox, 10)
    const jobs = wanted.map((t) => {
      const job = pending.get(t.id)
      if (job) return job
      if (enough(t.id) || Date.now() - (failedAt.get(t.id) ?? -REST) < REST) return
      const fresh = loadTile(t.id, t.bbox).finally(() => pending.delete(t.id))
      pending.set(t.id, fresh)
      return fresh
    })
    if (shown().length) tell()
    await Promise.all(jobs)
    if (!wanted.every((t) => enough(t.id))) throw new Error('Arrêts incomplets')
    return shown()
  } finally {
    watchers.delete(tell)
  }
}

export const getStop = (id: string) => seen.get(id)

/** Vue large : les seules gares de train, par tuiles de 400 km, en deux requêtes légères chacune. */
const WIDE = 6
const TRAIN_MODES = 'REGIONAL_RAIL,REGIONAL_FAST_RAIL,SUBURBAN,HIGHSPEED_RAIL,LONG_DISTANCE,NIGHT_RAIL'
/** Petits trains touristiques, funiculaires et gares où ne passent que des cars attendent que l'on zoome. */
const trainOnly = (b: Bbox) =>
  `&count=5000&cql_filter=${encodeURIComponent(
    `BBOX(geometrie,${b.join(',')},'EPSG:4326') AND nature LIKE '%voyageurs%' AND (nature_detaillee IS NULL OR nature_detaillee IN ('Gare TGV','Gare RER'))`,
  )}`
const stations = new Map<string, Stop>()
/** Chaque grande tuile dit si elle est complète : les deux sources ont répondu. */
const wideTiles = new Map<string, Promise<boolean>>()
const wideDone = new Set<string>()

/** « Gare de Bourg-Saint-Maurice » et « Bourg-St-Maurice » : le même nom, une fois dépouillé. */
const bare = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\bst\b/g, 'saint')
    .replace(/\b(gare|halte|arret|stazione|ferroviaire|voyageurs|sncf|de|du|des|d|la|le|les|l)\b|[^a-z]/g, '')

/** Les noms de l'IGN d'abord ; les horaires ajoutent les gares des pays voisins et disent lesquelles comptent. */
export function joinStations(ign: Stop[], served: Stop[]): Stop[] {
  const byName = new Map<string, Stop[]>()
  const trains = served.filter((s) => s.kind === 'train' && s.major).sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))
  return combine([ign.filter(named), trains, ign.filter((s) => !named(s))]).flatMap((s) => {
    const name = bare(s.name)
    const same = byName.get(name) ?? []
    // Chaque transporteur pose la gare à son idée, parfois à un kilomètre de la vraie.
    if (name && same.some((o) => distance([o.lng, o.lat], [s.lng, s.lat]) < 2000)) return []
    byName.set(name, [...same, s])
    const here = trains.find((t) => Math.abs(t.lat - s.lat) < 0.004 && Math.abs(t.lng - s.lng) < 0.006)
    return [{ ...s, rank: here?.rank ?? 0 }]
  })
}

async function loadWideTile(id: string, b: Bbox): Promise<boolean> {
  let list = await kvGet<Stop[]>('gares:' + id, MONTH)
  let whole = true
  if (!list) {
    const [ign, served] = await Promise.allSettled([fromBdTopo(b, trainOnly(b)), fromTimetables(b, 'v6', `&grouped=true&modes=${TRAIN_MODES}`)])
    const got = (r: PromiseSettledResult<Stop[]>) => (r.status === 'fulfilled' ? r.value : [])
    list = joinStations(got(ign), got(served))
    whole = ign.status === 'fulfilled' && served.status === 'fulfilled'
    if (whole) void kvSet('gares:' + id, list)
  }
  for (const s of list) {
    stations.set(s.id, s)
    seen.set(s.id, s)
  }
  if (whole) wideDone.add(id)
  else void wait(REST).then(() => wideTiles.delete(id))
  return whole
}

/** Comme `loadStops`, pour une carte très dézoomée. */
export async function loadStations(bbox: Bbox, onPart: (soFar: Stop[]) => void): Promise<Stop[]> {
  const known = () => [...stations.values()]
  const wanted = tilesFor(bbox, WIDE)
  const missing = wanted.filter((t) => !wideDone.has(t.id))
  if (missing.length && stations.size) onPart(known())
  const whole = await Promise.all(
    missing.map(async (t) => {
      const job = wideTiles.get(t.id) ?? loadWideTile(t.id, t.bbox)
      wideTiles.set(t.id, job)
      const ok = await job
      onPart(known())
      return ok
    }),
  )
  if (whole.includes(false)) throw new Error('Gares incomplètes')
  return known()
}

export interface Line { group: string; name: string; ends: string[] }
export interface Lines { list: Line[]; from: 'horaires' | 'osm' }

const VEHICLE: [RegExp, string][] = [
  [/RAIL|LONG_DISTANCE|METRO|SUBURBAN/, 'Trains'],
  [/SUBWAY|TRAM/, 'Métro et trams'],
  [/COACH|BUS/, 'Bus et cars'],
  [/ODM/, 'Sur réservation'],
  [/FUNICULAR|CABLE_CAR|LIFT/, 'Remontées'],
  [/FERRY/, 'Bateaux'],
]
const ORDER = VEHICLE.map(([, group]) => group)

const isNumbered = (l: Line) => Number(l.name.startsWith('Ligne '))
/** Dans l'ordre des groupes ; dans chacun, les noms parlants (TER, navettes), puis les numéros. */
const sorted = (lines: Line[]) =>
  lines.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || isNumbered(a) - isNumbered(b) || a.name.localeCompare(b.name, 'fr', { numeric: true }))

/** Les sigles des trains longue distance ne parlent qu'aux cheminots. */
const TRAINS: Record<string, string> = { 'TGV INOUI': 'TGV', EST: 'Eurostar', FR: 'Frecciarossa', ICN: 'Train de nuit', IC: 'Intercités' }

/** Un numéro seul ne dit pas ce qu'il est : « 6 » devient « Ligne 6 ». Un vrai nom se suffit. */
const numbered = (ref: string) => (/^(?=.*\d)\S+$|^\p{Lu}{1,4}$/u.test(ref) ? `Ligne ${ref}` : ref)

/** Ce que l'on lit à l'avant du véhicule : « TER », « Ligne Y51 », « Navette du Tour ». */
function lineName(group: string, raw: string): string {
  // Chaque train, car TER ou FlixBus porte son propre numéro : « TER 881304 » est un TER parmi d'autres.
  if (/^(TER|FlixBus)\b/i.test(raw)) return raw.split(/\s/)[0]
  if (group === 'Trains') {
    const ref = raw.replace(/\s*[A-Z]?\d+$/, '')
    return TRAINS[ref] ?? ref
  }
  const ref = raw.replace(/^ligne\s+(?=\S)/i, '')
  // « TA2A » est un sigle, « NAVETTE DU TOUR » un nom.
  return numbered(/\s|^\p{L}{6,}$/u.test(ref) ? calm(ref) : ref)
}

const TERMINAL = /[\s,-]+(gare routière|halte routière|ot|(bus|train) station)$/i
const STATION = /[\s-]+(gare[\s-](de[\s-]lyon|du[\s-]nord|de[\s-]l'est).*|montparnasse.*|austerlitz|porta \w+|part[\s-]dieu|perrache|saint[\s-]charles|flandres|centraal|centrale|le revard|ville)$/i

/** La ville suffit : « Paris Gare de Lyon » devient « Paris ». Sans virgule, qui sépare les destinations entre elles. */
function destination(group: string, raw: string): string {
  const name = stopName(raw.replace(/\s*-\s+/g, ' - '))
    .replace(TERMINAL, '')
    .replace(/-les-B\.?$/, '-les-Bains')
    // « LA NORMA Rond-Point » : un morceau en capitales au milieu du reste.
    .replace(/\p{Lu}{2,}(?:[ '-]\p{Lu}{2,})*(?!\p{L})/gu, (w) => (w.length > 3 && w !== 'SNCF' ? properName(w.toLowerCase()) : w))
    .replace(/\bSncf\b/, 'SNCF')
    .replace(/ - \p{Ll}/gu, (s) => s.toUpperCase())
  const city = name.replace(STATION, '').replace(/^Milano$/, 'Milan').replace(/^Torino$/, 'Turin')
  return (group === 'Trains' ? city : name).replace(/,\s*/g, ' - ')
}

interface Passage {
  mode: string
  headsign?: string
  displayName?: string
  routeShortName?: string
  agencyName?: string
  tripTo?: { name: string }
}

/** Réunit les passages d'une même ligne, avec ses destinations les plus fréquentes. */
export function parseLines(passages: Passage[]): Line[] {
  const lines = new Map<string, Line & { count: Map<string, number> }>()
  for (const p of passages) {
    const group = VEHICLE.find(([re]) => re.test(p.mode))?.[1]
    if (!group) continue
    const name = lineName(group, p.displayName || p.routeShortName || '') || stopName(p.agencyName ?? '')
    const key = `${group}|${name}`
    const line = lines.get(key) ?? { group, name, ends: [], count: new Map<string, number>() }
    lines.set(key, line)
    const to = destination(group, p.headsign || p.tripTo?.name || '')
    if (to) line.count.set(to, (line.count.get(to) ?? 0) + 1)
  }
  return sorted([...lines.values()].map(({ group, name, count }) => ({
    group, name,
    // Un bus va d'un bout à l'autre ; un train a souvent plus de destinations.
    ends: [...count].sort((a, b) => b[1] - a[1]).slice(0, group === 'Trains' ? 3 : 2).map(([to]) => to),
  })))
}

const ROUTE: Record<string, string> = { bus: 'Bus et cars', coach: 'Bus et cars', trolleybus: 'Bus et cars', train: 'Trains', tram: 'Métro et trams', light_rail: 'Métro et trams', ferry: 'Bateaux', funicular: 'Remontées' }

async function linesFromOsm([lng, lat]: LngLat): Promise<Line[]> {
  const near = `(around:90,${lat.toFixed(6)},${lng.toFixed(6)})`
  const elements = await osm(() =>
    overpass(
      `[out:json][timeout:12];(node${near}[public_transport];node${near}[highway=bus_stop];node${near}[railway];)->.s;` +
        'rel(bn.s)[type=route][route~"^(bus|coach|train|tram|light_rail|ferry|funicular|trolleybus)$"];out tags;',
    ),
  )
  const lines = new Map<string, Line>()
  for (const { tags: t = {} } of elements) {
    const id = `${t.route}|${t.ref ?? t.name}`
    if (lines.has(id)) continue
    const ends = t.from && t.to ? [t.from, t.to] : t.ref && t.name ? [t.name] : []
    lines.set(id, { group: ROUTE[t.route], name: numbered(t.ref ?? t.name ?? ''), ends })
  }
  return sorted([...lines.values()])
}

/** Lignes des prochains passages à l'arrêt. Sans passage connu, celles que décrit OpenStreetMap. */
export async function linesAt(s: Stop): Promise<Lines> {
  try {
    const next = async (radius: number, mode = '') =>
      (await timetables(() => fetchJson<{ stopTimes: Passage[] }>(
        `https://api.transitous.org/api/v5/stoptimes?center=${s.lat.toFixed(5)},${s.lng.toFixed(5)}&radius=${radius}&n=100${mode && `&mode=${mode}`}`,
      ))).stopTimes
    // Devant une grande gare, trams et bus passent si souvent qu'ils cacheraient les trains : on les demande à part.
    const passages = await Promise.all(s.kind === 'train' && s.major ? [next(200, 'RAIL'), next(90)] : [next(90)])
    const list = parseLines(passages.flat())
    if (list.length) return { list, from: 'horaires' }
  } catch {
    /* OpenStreetMap prend le relais */
  }
  return { list: await linesFromOsm([s.lng, s.lat]), from: 'osm' }
}
