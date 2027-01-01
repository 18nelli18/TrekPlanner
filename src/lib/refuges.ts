import type { NightKind } from '../types'
import type { ViewerItem } from '../store'
import { kvGet, kvSet } from './kv'
import { fetchJson, queue } from './net'
import { tilesFor, type Bbox } from './tiles'

/** Données refuges.info, licence CC BY-SA 2.0. */
export type RefugeKind = 'garde' | 'cabane' | 'gite' | 'eau' | 'danger'

export interface Refuge {
  id: number
  lng: number
  lat: number
  name: string
  type: string
  kind: RefugeKind
  alt: number | null
  places: number | null
  /** « Fermé », « Détruite », « Clés à récupérer »… vide si ouvert. */
  state: string
  closed: boolean
  url: string
}

export interface RefugeDetail {
  access: string
  remark: string
  owner: string
  facts: string[]
}

export const REFUGE_KINDS: { id: RefugeKind; label: string }[] = [
  { id: 'garde', label: 'Refuges gardés' },
  { id: 'cabane', label: 'Cabanes et abris' },
  { id: 'gite', label: 'Gîtes' },
  { id: 'eau', label: "Points d'eau" },
  { id: 'danger', label: 'Passages délicats' },
]

export const nightKindOf: Record<RefugeKind, NightKind | null> = {
  garde: 'refuge',
  cabane: 'cabane',
  gite: 'gite',
  eau: 'bivouac',
  danger: null,
}

const KIND: Record<number, RefugeKind> = { 3: 'danger', 7: 'cabane', 9: 'gite', 10: 'garde', 23: 'eau', 28: 'cabane', 29: 'cabane' }

interface ApiFeature {
  id: number
  geometry: { coordinates: [number, number] }
  properties: {
    nom: string
    type: { id: number; valeur: string }
    coord: { alt: number | null }
    etat: { valeur: string | null; id?: string }
    places: { valeur: number | string | null }
    lien: string
    info_comp?: Record<string, { nom: string; valeur: string | number | null }>
    acces?: { valeur: string | null }
    remarque?: { valeur: string | null }
    proprio?: { valeur: string | null }
  }
}

const refuges = new Map<number, Refuge>()
const loaded = new Set<string>()
const pending = new Map<string, Promise<void>>()
const run = queue(3)
const WEEK = 7 * 864e5

function parse(f: ApiFeature): Refuge | null {
  const p = f.properties
  const kind = KIND[p.type.id]
  if (!kind) return null
  const state = p.etat.valeur ?? ''
  return {
    id: f.id,
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    name: p.nom,
    type: p.type.valeur,
    kind,
    alt: p.coord.alt ?? null,
    places: Number(p.places.valeur) || null,
    state,
    closed: /d[ée]truit|ferm|inutilisable|tari/i.test(state),
    url: p.lien,
  }
}

async function loadTile(id: string, bbox: Bbox): Promise<void> {
  const key = `refuges1:${id}`
  let list = await kvGet<Refuge[]>(key, WEEK)
  if (!list) {
    const url = `https://www.refuges.info/api/bbox?bbox=${bbox.map((n) => n.toFixed(5)).join(',')}&nb_points=all&detail=simple&format=geojson`
    try {
      const res = await run(() => fetchJson<{ features: ApiFeature[] }>(url))
      list = res.features.flatMap((f) => parse(f) ?? [])
      void kvSet(key, list)
    } catch (e) {
      // Sans réseau, une vieille liste vaut mieux que rien.
      list = await kvGet<Refuge[]>(key)
      if (!list) throw e
    }
  }
  for (const r of list) refuges.set(r.id, r)
  loaded.add(id)
}

/** Charge la zone puis renvoie tous les points connus. Échoue seulement si rien n'a pu être lu. */
export async function loadRefuges(bbox: Bbox): Promise<Refuge[]> {
  const results = await Promise.allSettled(
    tilesFor(bbox, 9).map((t) => {
      if (loaded.has(t.id)) return
      let job = pending.get(t.id)
      if (!job) {
        job = loadTile(t.id, t.bbox).finally(() => pending.delete(t.id))
        pending.set(t.id, job)
      }
      return job
    }),
  )
  const failed = results.filter((r) => r.status === 'rejected')
  if (failed.length && failed.length === results.length) throw failed[0].reason
  return [...refuges.values()]
}

export const getRefuge = (id: number) => refuges.get(id)

/** L'API mélange du BBCode et des liens : on n'en garde que le texte. */
export function plain(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/\[url=[^\]]*\](.*?)\[\/url\]/gi, '$1')
    .replace(/\[\/?[a-z*]+(=[^\]]*)?\]/gi, '')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function refugeDetail(id: number): Promise<RefugeDetail> {
  const res = await fetchJson<{ features?: ApiFeature[] } & Partial<ApiFeature>>(
    `https://www.refuges.info/api/point?id=${id}&detail=complet&format=geojson`,
  )
  const p = (res.features?.[0] ?? (res as ApiFeature)).properties
  const facts = Object.entries(p.info_comp ?? {}).flatMap(([k, v]) => {
    if (k === 'places' || v.valeur === null || v.valeur === '' || v.valeur === 'Inconnu') return []
    if (v.valeur === 'Oui') return [v.nom]
    if (v.valeur === 'Non' || v.valeur === 0) return k === 'eau' ? ["Pas d'eau à moins de 100 m"] : []
    return [`${v.nom} : ${v.valeur}`]
  })
  return { access: plain(p.acces?.valeur), remark: plain(p.remarque?.valeur), owner: plain(p.proprio?.valeur), facts }
}

const SITE = 'https://www.refuges.info'
const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

export interface ApiComment {
  id_commentaire: number
  date_commentaire: string
  texte_commentaire: string | null
  auteur_commentaire: string | null
  'photo-reduite'?: string
  'photo-originale'?: string
}

/** Les commentaires arrivent dans un objet numéroté, licence comprise ; seuls ceux qui ont une photo nous servent. */
export function readPhotos(res: Record<string, ApiComment | string>, name: string, page: string): ViewerItem[] {
  return Object.values(res).flatMap((c) => {
    if (typeof c === 'string' || !c['photo-reduite']) return []
    const [y, m, d] = c.date_commentaire.slice(0, 10).split('-').map(Number)
    // Une phrase courte est une légende ; un long avis reste à lire sur le site.
    const text = plain(c.texte_commentaire)
    return [{
      id: `r${c.id_commentaire}`,
      title: text && text.length <= 90 ? text : name,
      credit: `${c.auteur_commentaire || 'Anonyme'}, ${month.format(new Date(y, m - 1, d))}, CC BY-SA 2.0, refuges.info`,
      link: `${page}#C${c.id_commentaire}`,
      small: SITE + c['photo-reduite'],
      image: SITE + (c['photo-originale'] ?? c['photo-reduite']),
    }]
  })
}

/** Photos de la fiche refuges.info, les plus récentes d'abord. */
export async function refugePhotos(id: number, name: string): Promise<ViewerItem[]> {
  const res = await fetchJson<Record<string, ApiComment | string>>(`${SITE}/api/commentaires?id_point=${id}&format_texte=texte`)
  return readPhotos(res, name, `${SITE}/point/${id}/`)
}
