import type { LngLat } from '../types'
import { distance, simplify } from './geo'
import { kvGet, kvSet } from './kv'
import { tilesFor, type Bbox } from './tiles'
import { features } from './wfs'

/**
 * Sentiers de randonnée de la BD TOPO : réseaux des départements, des parcs et des communes.
 * L'IGN note sur chaque tronçon de chemin les itinéraires qui y passent. On charge les tronçons
 * plutôt que les itinéraires : certains départements livrent tout leur réseau en un seul objet de 17 Mo.
 */
export interface Trail {
  /** Itinéraires qui passent ici. Vide si l'IGN n'en donne pas de vrai nom. */
  names: string[]
  lines: LngLat[][]
}

export const MONTH = 30 * 86400e3
/** À ce niveau, le réseau le plus dense tient sous la limite de 5 000 objets par requête. */
const TILE = 11

/** Numéros de lot laissés à la place d'un nom : « Pdipr73 3335ot », « Itineraire_autre_3423et ». */
const LOT = /^(pdipr|itin[ée]raires?[ _]autre)[\s_\d-]*((et|ot|e|o)[\s_\d-]*)*$/i

export function trailNames(raw: string | null): string[] {
  const names = (raw ?? '')
    .split('/')
    .map((n) => n.trim())
    .filter((n) => n && !LOT.test(n))
    .map((n) => n.replace(/_+/g, ' ').replace(/^\p{Ll}/u, (c) => c.toUpperCase()))
  return [...new Set(names)]
}

/** Raboute les tronçons qui se suivent, d'un croisement à l'autre : le nom a la place de s'écrire. */
export function stitch(lines: LngLat[][]): LngLat[][] {
  const at = (p: LngLat) => p.join()
  const ends = new Map<string, number[]>()
  lines.forEach((l, i) => {
    for (const p of [l[0], l[l.length - 1]]) ends.set(at(p), [...(ends.get(at(p)) ?? []), i])
  })
  const used = new Set<number>()
  const grow = (line: LngLat[]) => {
    for (;;) {
      const tip = at(line[line.length - 1])
      const here = ends.get(tip)!
      const next = here.find((i) => !used.has(i))
      if (here.length !== 2 || next === undefined) return line
      used.add(next)
      const more = lines[next]
      line = line.concat((at(more[0]) === tip ? more : [...more].reverse()).slice(1))
    }
  }
  return lines.flatMap((l, i) => {
    if (used.has(i)) return []
    used.add(i)
    return [grow(grow(l).reverse())]
  })
}

/** Écart entre deux rappels du même nom, en mètres. */
const REPEAT = 2500

/** Où écrire chaque nom : au milieu de ses plus longs bouts, là où il passe seul de préférence. */
export function labels(trails: Trail[]): { name: string; at: LngLat }[] {
  const spots = new Map<string, { at: LngLat; shared: number; length: number }[]>()
  for (const { names, lines } of trails) {
    if (!names.length) continue
    for (const line of lines) {
      const length = line.reduce((sum, p, i) => (i ? sum + distance(line[i - 1], p) : 0), 0)
      const spot = { at: line[line.length >> 1], shared: names.length, length }
      for (const name of names) {
        if (!spots.has(name)) spots.set(name, [])
        spots.get(name)!.push(spot)
      }
    }
  }
  return [...spots].flatMap(([name, list]) => {
    const kept: LngLat[] = []
    for (const { at } of list.sort((a, b) => a.shared - b.shared || b.length - a.length))
      if (kept.every((k) => distance(k, at) > REPEAT)) kept.push(at)
    // « Lac Blanc (Depuis la Flégère Via…) » : la parenthèse reste pour le survol.
    return kept.map((at) => ({ name: name.replace(/(?<=.)\s*\(.*$/, ''), at }))
  })
}

/** Charge une zone carré par carré, une seule fois chacun. `onPart` donne les sentiers au fil de l'eau. */
export function bySquare(level: number, load: (id: string, box: Bbox) => Promise<Trail[]>) {
  const loading = new Map<string, Promise<Trail[]>>()
  const square = (id: string, box: Bbox) => {
    let trails = loading.get(id)
    if (!trails) {
      trails = load(id, box)
      trails.catch(() => loading.delete(id))
      loading.set(id, trails)
    }
    return trails
  }
  return async (box: Bbox, onPart: (trails: Trail[]) => void): Promise<Trail[]> => {
    const got: Trail[] = []
    const results = await Promise.allSettled(
      tilesFor(box, level).map((t) => square(t.id, t.bbox).then((trails) => {
        got.push(...trails)
        onPart(got)
      })),
    )
    // Un carré en panne ne cache pas les autres ; si rien n'est venu, on le dit.
    if (!got.length && results.some((r) => r.status === 'rejected')) throw new Error('injoignable')
    return got
  }
}

async function load(id: string, box: Bbox): Promise<Trail[]> {
  const key = `sentiers:${id}`
  const saved = await kvGet<Trail[]>(key, MONTH)
  if (saved) return saved
  const pieces = await features<{ cpx_toponyme_itineraire_autre: string | null }, { coordinates: number[][] }>(
    'BDTOPO_V3:troncon_de_route',
    `cpx_nature_itineraire_autre LIKE '%pédestre%' AND BBOX(geometrie,${box.map((v) => v.toFixed(5)).join(',')},'EPSG:4326')`,
    { fields: 'cpx_toponyme_itineraire_autre,geometrie', count: 5000 },
  )
  const groups = new Map<string, Trail>()
  for (const { properties, geometry } of pieces) {
    const names = trailNames(properties.cpx_toponyme_itineraire_autre)
    const group = names.join('\n')
    if (!groups.has(group)) groups.set(group, { names, lines: [] })
    groups.get(group)!.lines.push(geometry.coordinates.map(([x, y]): LngLat => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]))
  }
  const trails = [...groups.values()].map((t) => ({ names: t.names, lines: stitch(t.lines).map((l) => simplify(l, 3)) }))
  void kvSet(key, trails)
  return trails
}

/** Sentiers de la zone que la base de l'IGN donne comme balisés. */
export const trailsIn = bySquare(TILE, load)
