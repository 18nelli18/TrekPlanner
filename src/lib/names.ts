import type { LngLat, Waypoint } from '../types'
import { distance } from './geo'
import { around } from './tiles'
import { fetchJson } from './net'

export const label = (w: Waypoint) => w.name || w.autoName || 'Point sur la carte'

/** Classes BD TOPO qui parlent à un marcheur, et combien on accepte d'aller les chercher loin. */
const REACH: [RegExp, number][] = [
  [/^refuge$/i, 120],
  [/col|sommet|pic|crête|brèche|cirque/i, 250],
  [/^lac$|plan d.eau/i, 250],
  [/gare/i, 120],
  [/lieu-dit|quartier|hameau/i, 350],
]
const SKIP = /itin[ée]raire|transport par cable|cours d.eau/i

interface Toponym {
  geometry: { type: string; coordinates: unknown }
  properties: { graphie_du_toponyme: string; classe_de_l_objet: string; nature_de_l_objet: string }
}

const SMALL = /^(de|du|des|la|le|les|à|au|aux|et|en|sur|sous|lès|dit|dite)$/

/** La BD TOPO écrit tout en minuscules : « refuge du lac blanc » devient « Refuge du Lac Blanc ». */
export const properName = (raw: string) =>
  raw.replace(/[\p{L}\p{N}]+/gu, (word, at: number) => {
    const elided = /^['’]/.test(raw.slice(at + word.length)) && word.length === 1
    return at > 0 && (elided || SMALL.test(word)) ? word : word[0].toUpperCase() + word.slice(1)
  })

function firstPoint(c: unknown): LngLat {
  let x = c as unknown[]
  while (Array.isArray(x[0])) x = x[0] as unknown[]
  return [x[0] as number, x[1] as number]
}

async function toponymsAround(p: LngLat, metres: number): Promise<{ name: string; away: number; reach: number }[]> {
  const url =
    'https://data.geopf.fr/wfs/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=BDTOPO_V3:toponymie' +
    `&outputFormat=application/json&srsName=EPSG:4326&count=400&bbox=${around(p, metres).map((n) => n.toFixed(5)).join(',')},EPSG:4326`
  const res = await fetchJson<{ features: Toponym[] }>(url, {}, 10000)
  return res.features.flatMap((f) => {
    const { graphie_du_toponyme: name, classe_de_l_objet: cls, nature_de_l_objet: nature } = f.properties
    const reach = REACH.find(([re]) => re.test(nature ?? '') || re.test(cls))?.[1]
    if (!name || !reach || SKIP.test(cls)) return []
    return [{ name, reach, away: distance(p, firstPoint(f.geometry.coordinates)) }]
  })
}

/** Nom IGN du lieu ; à défaut, « Vers » suivi du lieu-dit le plus proche. */
export async function toponym(p: LngLat): Promise<string | null> {
  const near = (await toponymsAround(p, 420)).sort((a, b) => a.away / a.reach - b.away / b.reach)[0]
  if (near && near.away <= near.reach) return properName(near.name)
  const far = (await toponymsAround(p, 1800)).sort((a, b) => a.away - b.away)[0]
  return far ? `Vers ${properName(far.name).replace(/^(L['’]|Les? |La )/, (m) => m.toLowerCase())}` : null
}

export interface Place {
  name: string
  detail: string
  lng: number
  lat: number
}

interface Completion {
  results: { x: number; y: number; fulltext: string; kind?: string; city?: string; zipcode?: string; names?: string[] }[]
}

const KIND_FR: Record<string, string> = { street: 'rue', housenumber: 'adresse', locality: 'lieu-dit', municipality: 'commune' }
const COORDS = /^\s*(-?\d{1,2}[.,]\d+)\s*[,; ]\s*(-?\d{1,3}[.,]\d+)\s*$/

/** Recherche de lieux (Géoplateforme) ; accepte aussi « 45.98, 6.89 ». */
export async function searchPlaces(text: string, signal: AbortSignal): Promise<Place[]> {
  const m = COORDS.exec(text)
  if (m) {
    const [lat, lng] = [m[1], m[2]].map((s) => Number(s.replace(',', '.')))
    return [{ name: `${lat}, ${lng}`, detail: 'Coordonnées', lat, lng }]
  }
  const url =
    'https://data.geopf.fr/geocodage/completion/?type=PositionOfInterest,StreetAddress&maximumResponses=8&text=' +
    encodeURIComponent(text)
  const res = await fetchJson<Completion>(url, { signal }, 8000)
  const seen = new Set<string>()
  return res.results.flatMap((r) => {
    const name = r.names?.[0] ?? r.fulltext.split(',')[0]
    const detail = r.fulltext.split(',').slice(1).join(',').trim()
    const id = `${name}|${detail}`
    if (seen.has(id)) return []
    seen.add(id)
    return [{ name, detail: [KIND_FR[r.kind ?? ''] ?? r.kind, detail].filter(Boolean).join(', '), lng: r.x, lat: r.y }]
  })
}

/** Pour un voyage : les gares et les communes d'abord, et la ville avec le nom d'une rue ou d'un quartier. */
export function travelPlaces(places: Place[]): Place[] {
  const rank = (p: Place) => (/^gare (voyageurs|routi)/i.test(p.detail) ? 0 : /^(commune|administratif)/i.test(p.detail) ? 1 : 2)
  const seen = new Set<string>()
  return places
    .map((p) => {
      const city = /\d{5} (.+)$/.exec(p.detail)?.[1]
      return city && !p.name.toLowerCase().includes(city.toLowerCase()) ? { ...p, name: `${p.name}, ${city}` } : p
    })
    .sort((a, b) => rank(a) - rank(b))
    .filter((p) => {
      // La même commune revient sous deux ou trois natures.
      const key = rank(p) === 1 ? p.name : `${p.name}|${p.detail}`
      return !seen.has(key) && seen.add(key)
    })
}
