import type { LngLat } from '../types'
import { distance } from './geo'

export type Bbox = [west: number, south: number, east: number, north: number]

const lat2y = (lat: number, n: number) => {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)
}
const y2lat = (y: number, n: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI

/** Tuiles de niveau `z` qui couvrent la zone : l'unité de cache des données chargées. */
export function tilesFor([w, s, e, n]: Bbox, z: number): { id: string; bbox: Bbox }[] {
  const k = 2 ** z
  const x0 = Math.floor(((w + 180) / 360) * k)
  const x1 = Math.floor(((e + 180) / 360) * k)
  const y0 = lat2y(n, k)
  const y1 = lat2y(s, k)
  const out: { id: string; bbox: Bbox }[] = []
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      out.push({
        id: `${z}/${x}/${y}`,
        bbox: [(x / k) * 360 - 180, y2lat(y + 1, k), ((x + 1) / k) * 360 - 180, y2lat(y, k)],
      })
  return out
}

export function around([lng, lat]: LngLat, metres: number): Bbox {
  const dy = metres / 111320
  const dx = dy / Math.cos((lat * Math.PI) / 180)
  return [lng - dx, lat - dy, lng + dx, lat + dy]
}

export function wmts(layer: string, format: 'jpeg' | 'png', secured = false): string {
  // « ign_scan_ws » est la clé publique donnée par l'IGN pour les fonds SCAN.
  const root = secured ? 'https://data.geopf.fr/private/wmts?apikey=ign_scan_ws&' : 'https://data.geopf.fr/wmts?'
  return (
    `${root}SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&FORMAT=image/${format}` +
    '&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}'
  )
}

/** Là où le navigateur range les tuiles téléchargées. */
export const MAPS = 'trace-cartes'
export const PLAN = wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png')
export const TOP25 = wmts('GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN25TOUR', 'jpeg', true)
/** Là où l'IGN s'arrête. Libre d'usage si on la cite et si on n'en télécharge pas en masse : jamais gardée hors ligne. */
export const ABROAD = 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png'
/** Adresse de la tuile « z/x/y » d'un fond. */
export function tileUrl(layer: string, id: string): string {
  const [z, x, y] = id.split('/')
  return layer.replace('{z}', z).replace('{x}', x).replace('{y}', y)
}

/** Largeur gardée de part et d'autre du tracé, en mètres : large pour se situer, étroite pour le détail. */
const MARGIN: Record<number, number> = {
  6: 30000, 7: 30000, 8: 30000, 9: 30000, 10: 20000, 11: 12000, 12: 6000, 13: 4000, 14: 2500, 15: 1500, 16: 900,
}
/** Un point du tracé tous les tant de mètres suffit : c'est bien moins que la plus petite marge. */
const EVERY = 300

/** Tuiles à garder pour suivre ces lignes sans réseau. */
export function corridor(lines: LngLat[][]): string[] {
  const points = lines.flatMap((line) => {
    let last: LngLat | null = null
    return line.filter((p, i) => {
      if (last && i < line.length - 1 && distance(last, p) < EVERY) return false
      last = p
      return true
    })
  })
  const ids = new Set<string>()
  for (const [z, margin] of Object.entries(MARGIN))
    for (const p of points) for (const t of tilesFor(around(p, margin), Number(z))) ids.add(t.id)
  return [...ids]
}
