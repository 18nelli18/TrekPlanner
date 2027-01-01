import type { LngLat } from '../types'
import type { ViewerItem } from '../store'
import { distance } from './geo'
import { kvGet, kvSet } from './kv'
import { md5 } from './md5'
import { fetchJson, queue, wait } from './net'
import { around, tilesFor, type Bbox } from './tiles'

/*
 * Photos géolocalisées de Wikimedia Commons.
 * Wikimedia freine vite ceux qui multiplient les recherches : on en fait une seule par grand carré, gardée un mois,
 * et on déduit l'adresse des vignettes du nom de fichier. Auteur et licence ne se demandent qu'à l'ouverture d'une photo.
 */

export interface Photo extends ViewerItem {
  lng: number
  lat: number
  thumb: string
  distance?: number
}

/** Ce qu'on garde d'une photo : numéro de page, nom de fichier, position. */
type Row = [page: number, file: string, lng: number, lat: number]
type Tile = ReturnType<typeof tilesFor>[number]
interface Loaded {
  photos: Photo[]
  /** La recherche a atteint son plafond : il y a d'autres photos dans ce carré. */
  full: boolean
}

const API = 'https://commons.wikimedia.org/w/api.php?'
const FILES = 'https://upload.wikimedia.org/wikipedia/commons'
const LIMIT = 500
/** Attente avant chaque nouvel essai, en ms. */
const RETRY = [500, 2000, 5000]
const MONTH = 30 * 24 * 3600 * 1000
/** Carrés d'environ 14 km de côté en France. */
const WIDE = 11
const FINE = 14

const text = (html: string | undefined) =>
  html ? (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').trim() : ''

const cleanTitle = (file: string) =>
  file.replace(/\.[a-z]+$/i, '').replace(/[_]+/g, ' ').replace(/\s*\(\d{6,}\)/, '').trim()

/** Adresse d'une image, à la largeur voulue ou dans sa taille d'origine. */
export function fileUrl(file: string, width?: number): string {
  const name = file.replace(/ /g, '_')
  const hash = md5(name)
  const path = `${hash[0]}/${hash.slice(0, 2)}/${encodeURIComponent(name)}`
  if (!width) return `${FILES}/${path}`
  // Au-delà de 160 octets, Wikimedia abrège le nom des vignettes.
  const short = new TextEncoder().encode(name).length > 160 ? 'thumbnail.jpg' : encodeURIComponent(name)
  return `${FILES}/thumb/${path}/${width}px-${short}`
}

const toPhotos = (rows: Row[]): Photo[] =>
  rows.map(([page, file, lng, lat]) => {
    const thumb = fileUrl(file, 250)
    return {
      id: `c${page}`, page, lng, lat, thumb, small: thumb, image: fileUrl(file, 1280), original: fileUrl(file),
      title: cleanTitle(file), credit: '', link: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`,
    }
  })

/**
 * Photos JPEG à moins de `metres` d'un point. On passe par le moteur de recherche : il rend les mêmes photos
 * que la recherche géographique de l'API (`list=geosearch`), qui met plus de deux secondes à répondre.
 */
async function search([lng, lat]: LngLat, metres: number, tries = 0): Promise<{ rows: Row[]; full: boolean }> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6', gsrlimit: String(LIMIT), gsrinfo: '', gsrprop: '',
    gsrsearch: `filemime:image/jpeg nearcoord:${Math.ceil(metres)}m,${lat.toFixed(5)},${lng.toFixed(5)}`,
    prop: 'coordinates', colimit: String(LIMIT),
  })
  try {
    const res = await fetchJson<{
      query?: { pages: Record<string, { pageid: number; title: string; coordinates?: { lat: number; lon: number }[] }> }
      continue?: { gsroffset?: number }
      error?: { code: string }
    }>(API + q)
    // Saturée, l'API répond 200 avec une erreur : à ne pas confondre avec « aucune photo ici ».
    if (res.error) throw new Error(res.error.code)
    const rows = Object.values(res.query?.pages ?? {}).flatMap((p): Row[] => {
      const c = p.coordinates?.[0]
      return c ? [[p.pageid, p.title.replace(/^[^:]+:/, ''), c.lon, c.lat]] : []
    })
    return { rows, full: !!res.continue?.gsroffset }
  } catch (e) {
    if (tries === RETRY.length) throw e
    await wait(RETRY[tries])
    return search([lng, lat], metres, tries + 1)
  }
}

const run = queue(3)
const loaded = new Map<string, Loaded>()
const pending = new Map<string, Promise<Loaded>>()
/** Carrés de la dernière zone affichée : ceux qu'on a quittés avant leur tour ne sont pas demandés. */
let wanted = new Set<string>()

interface Saved {
  rows: Row[]
  full: boolean
}
const keep = (id: string, { rows, full }: Saved): Loaded => {
  const tile = { photos: toPhotos(rows), full }
  loaded.set(id, tile)
  return tile
}

/** Un carré déjà connu, en mémoire ou sur l'appareil. */
async function known(id: string): Promise<Loaded | undefined> {
  const tile = loaded.get(id)
  if (tile) return tile
  const saved = await kvGet<Saved>(`photos:${id}`, MONTH)
  return saved && keep(id, saved)
}

function loadTile({ id, bbox: [w, s, e, n] }: Tile): Promise<Loaded> {
  let job = pending.get(id)
  if (!job) {
    job = (async () => {
      const tile = await known(id)
      if (tile) return tile
      const centre: LngLat = [(w + e) / 2, (s + n) / 2]
      const { rows, full } = await run(() => {
        if (!wanted.has(id)) throw new Error('zone quittée')
        return search(centre, Math.max(distance(centre, [w, s]), distance(centre, [e, n])))
      })
      // La recherche se fait en cercle : on ne garde que ce qui tombe dans le carré.
      const saved = { rows: rows.filter(([, , lng, lat]) => lng >= w && lng < e && lat >= s && lat < n), full }
      void kvSet(`photos:${id}`, saved)
      return keep(id, saved)
    })().finally(() => pending.delete(id))
    pending.set(id, job)
  }
  return job
}

const isIn = (child: Tile, parent: Tile) => {
  const [, x, y] = child.id.split('/').map(Number)
  const [, px, py] = parent.id.split('/').map(Number)
  return x >> 1 === px && y >> 1 === py
}

/** Photos de la zone affichée. `onPart` reçoit celles déjà trouvées à mesure que les carrés arrivent. */
export async function photosIn(box: Bbox, zoom: number, onPart: (soFar: Photo[]) => void): Promise<Photo[]> {
  const [w, s, e, n] = box
  const mine = new Set<string>()
  wanted = mine
  const found = new Map<string, Photo>()
  const add = (tile: Loaded) => {
    for (const p of tile.photos) if (p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n) found.set(p.id, p)
  }
  // Tout ce qui est en mémoire d'un coup : les vignettes en place ne disparaissent pas le temps de la recherche.
  loaded.forEach(add)
  onPart([...found.values()])
  const visit = async (t: Tile, z: number): Promise<void> => {
    mine.add(t.id)
    const isNew = !loaded.has(t.id)
    const tile = await loadTile(t)
    add(tile)
    if (isNew) onPart([...found.values()])
    // Carré trop riche (Chamonix, Grenoble…) : on l'affine quand la carte est assez proche.
    if (tile.full && z < FINE && zoom >= z + 1)
      await Promise.allSettled(tilesFor(box, z + 1).filter((c) => isIn(c, t)).map((c) => visit(c, z + 1)))
  }
  const centre: LngLat = [(w + e) / 2, (s + n) / 2]
  const away = ({ bbox: b }: Tile) => distance(centre, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2])
  const results = await Promise.allSettled(tilesFor(box, WIDE).sort((a, b) => away(a) - away(b)).map((t) => visit(t, WIDE)))
  if (results.every((r) => r.status === 'rejected')) throw new Error('photos indisponibles')
  return [...found.values()]
}

/** Photos autour d'un lieu, les plus proches d'abord. */
export async function photosNear(at: LngLat, radius = 500): Promise<Photo[]> {
  const tiles = await Promise.all(tilesFor(around(at, radius), WIDE).map((t) => known(t.id)))
  const list = tiles.every((t) => t && !t.full)
    ? tiles.flatMap((t) => t!.photos)
    : toPhotos((await run(() => search(at, radius))).rows)
  return list
    .map((p) => ({ ...p, distance: distance(at, [p.lng, p.lat]) }))
    .filter((p) => p.distance <= radius)
    .sort((a, b) => a.distance - b.distance)
}

const credits = new Map<number, string>()

/** Auteur et licence d'une photo. La réponse sert aussi pour ses voisines, en une seule requête. */
export async function creditOf(page: number, neighbours: number[]): Promise<string> {
  const have = credits.get(page)
  if (have) return have
  const pages = [page, ...neighbours.filter((p) => p !== page && !credits.has(p))].slice(0, 50)
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', prop: 'imageinfo', iiprop: 'user|extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName', pageids: pages.join('|'), maxage: '86400', smaxage: '86400',
  })
  const res = await fetchJson<{
    query?: { pages: Record<string, { pageid: number; imageinfo?: { user: string; extmetadata?: Record<string, { value: string }> }[] }> }
  }>(API + q)
  for (const p of Object.values(res.query?.pages ?? {})) {
    const info = p.imageinfo?.[0]
    if (info)
      credits.set(p.pageid, [text(info.extmetadata?.Artist?.value) || info.user, info.extmetadata?.LicenseShortName?.value, 'Wikimedia Commons'].filter(Boolean).join(', '))
  }
  return credits.get(page) ?? 'Wikimedia Commons'
}
