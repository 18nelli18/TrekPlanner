import type { LngLat } from '../types'
import type { Bbox } from './tiles'
import { tilesFor } from './tiles'
import { kvGet, kvSet } from './kv'
import { features, patient } from './wfs'
import { PARKS, RULES, STATUSES, type Rule, type Status } from './bivouac-regles'

/** Code de l'urbanisme, articles R111-32 à R111-35 : le camping hors terrain aménagé. */
const LAW = 'https://www.legifrance.gouv.fr/codes/id/LEGISCTA000031721246'
/** Fédération des réserves : une fiche et un contact pour chacune. */
const RESERVES = 'https://reserves-naturelles.org/'
const MONTH = 30 * 86400e3

/** Couches de l'IGN. `skip` écarte les périmètres sans règle propre : aires d'adhésion, zones tampons. */
const KINDS = {
  parc: { layer: 'patrinat_pn2:pn', skip: 'FR34', label: 'cœur de parc national' },
  nationale: { layer: 'patrinat_rnn:rnn', skip: 'FR95', label: 'réserve naturelle nationale' },
  regionale: { layer: 'patrinat_rnr:rnr', skip: 'FR95', label: 'réserve naturelle régionale' },
  corse: { layer: 'patrinat_rnc:pnm', skip: 'FR95', label: 'réserve naturelle de Corse' },
  site: { layer: 'patrinat_sc:sc', skip: 'FR95', label: 'site classé' },
} as const
type Kind = keyof typeof KINDS

interface Props { id_mnhn: string; nom_site: string }
interface Shape { id: string; name: string; geometry: GeoJSON.Geometry; bbox: Bbox }
export interface Zone extends Shape { status: Status }

/** Ce que l'on sait du bivouac à un endroit. `libre` : aucune zone protégée connue. */
export interface Answer {
  status: Status | 'libre' | 'etranger'
  place: string
  text: string
  link?: string
  /** Règle relevée à la main pour cette zone, et non règle générale. */
  own?: boolean
}

function ruleOf(kind: Kind, id: string): Rule {
  if (RULES[id]) return RULES[id]
  if (kind === 'site')
    return { status: 'verifier', link: LAW, text: "Le camping isolé est interdit en site classé, sauf dérogation. Pour une seule nuit de bivouac, demandez en mairie." }
  if (id.startsWith('FR35'))
    return { status: 'verifier', link: PARKS, text: 'Réserve intégrale : même l\'accès peut y être interdit. À vérifier auprès du parc.' }
  return { status: 'verifier', link: RESERVES, text: 'Règle non trouvée pour cette réserve. Beaucoup interdisent de camper : demandez-lui avant de partir.' }
}

/** « Gorges De L'Ardèche » devient « Gorges de l'Ardèche ». */
export function tidy(name: string): string {
  if (name === 'Ecrins') return 'Écrins'
  const base = name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : name
  return base
    .replace(/([\s-])(De|Du|Des|La|Le|Les|Et|Sur|Au|Aux|En|Dit|Dite)(?=[\s-])/g, (_, a, b) => a + b.toLowerCase())
    .replace(/([\s-])([DL])(['’])/g, (_, a, b, c) => a + b.toLowerCase() + c)
}

const query = <G>(kind: Kind, filter: string, light: boolean) =>
  features<Props, G>(KINDS[kind].layer, `${filter} AND id_mnhn NOT LIKE '${KINDS[kind].skip}%'`, { fields: light ? 'id_mnhn,nom_site' : '' })

const inCorsica = ([w, s, e, n]: Bbox) => e > 8.4 && w < 9.7 && s < 43.1 && n > 41.2

/* Ce qui vaut pour un endroit précis */

const answers = new Map<string, Promise<Answer[]>>()

/** Règles du bivouac en un point, la plus stricte d'abord. Échoue si une source manque : ne rien dire vaut mieux que se tromper. */
export function bivouacAt(at: LngLat): Promise<Answer[]> {
  const key = at.map((v) => v.toFixed(5)).join(',')
  let answer = answers.get(key)
  if (!answer) {
    answer = ask(at)
    answer.catch(() => answers.delete(key))
    answers.set(key, answer)
  }
  return answer
}

async function ask([lng, lat]: LngLat): Promise<Answer[]> {
  const here = `INTERSECTS(geom,SRID=4326;POINT(${lng.toFixed(6)} ${lat.toFixed(6)}))`
  const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => k !== 'corse' || inCorsica([lng, lat, lng, lat]))
  const [towns, ...found] = await Promise.all([
    patient<{ nom: string; codeDepartement?: string }[]>(`https://geo.api.gouv.fr/communes?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&fields=nom,codeDepartement`),
    ...kinds.map((k) => query<null>(k, here, true)),
  ])
  return sum(
    found.flatMap((list, i) => list.map(({ properties: p }) => ({ kind: kinds[i], id: p.id_mnhn, name: p.nom_site }))),
    towns[0],
  )
}

export function sum(zones: { kind: Kind; id: string; name: string }[], town?: { nom: string; codeDepartement?: string }): Answer[] {
  // Un parc ou une réserve a sa propre règle : elle dit plus que celle, générale, des sites classés.
  const own = zones.filter((z) => z.kind !== 'site')
  const list = (own.length ? own : zones.slice(0, 1)).map((z) => {
    const { status, text, link } = ruleOf(z.kind, z.id)
    const label = z.id.startsWith('FR35') ? 'réserve intégrale' : KINDS[z.kind].label
    return { status, text, link, own: z.id in RULES, place: `${tidy(z.name)}, ${label}` }
  })
  if (list.length) return list.sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status))
  if (!town) return [{ status: 'etranger', place: 'Hors de France', text: 'Les règles ne sont connues ici que pour la France.' }]
  if (/^2[AB]$/.test(town.codeDepartement ?? ''))
    return [{
      status: 'verifier', place: `${town.nom}, Corse`, link: 'https://pnr-resa.corsica',
      text: 'Sur le GR 20, camper et bivouaquer est interdit hors des aires des refuges, à réserver. Ailleurs, demandez en mairie.',
    }]
  return [{
    status: 'libre', place: town.nom, link: LAW,
    text: "Il faut l'accord du propriétaire du terrain, et camper au bord de la mer est interdit. Un arrêté local peut aussi l'interdire : la mairie le sait.",
  }]
}

/* Ce qui se dessine sur la carte */

/** Contours gardés au mètre près : deux fois moins lourds, sans différence visible. */
function lighten(g: GeoJSON.Geometry): { geometry: GeoJSON.Geometry; bbox: Bbox } {
  const bbox: Bbox = [Infinity, Infinity, -Infinity, -Infinity]
  const walk = (c: unknown): unknown => {
    if (!Array.isArray(c)) return c
    if (typeof c[0] !== 'number') return c.map(walk)
    const [x, y] = [Math.round(c[0] * 1e5) / 1e5, Math.round((c[1] as number) * 1e5) / 1e5]
    bbox[0] = Math.min(bbox[0], x)
    bbox[1] = Math.min(bbox[1], y)
    bbox[2] = Math.max(bbox[2], x)
    bbox[3] = Math.max(bbox[3], y)
    return [x, y]
  }
  const geometry = { ...g, coordinates: walk((g as GeoJSON.Polygon).coordinates) } as GeoJSON.Geometry
  return { geometry, bbox }
}

const shapes = new Map<string, Promise<Shape[]>>()

function shapesIn(kind: Kind, tile: { id: string; bbox: Bbox }): Promise<Shape[]> {
  const key = `bivouac:${kind}:${tile.id}`
  let job = shapes.get(key)
  if (!job) {
    job = (async () => {
      const kept = await kvGet<Shape[]>(key, MONTH)
      if (kept) return kept
      const features = await query<GeoJSON.Geometry>(kind, `BBOX(geom,${tile.bbox.map((v) => v.toFixed(5)).join(',')},'EPSG:4326')`, false)
      const list = features.filter((f) => f.geometry).map(({ properties: p, geometry }) => ({ id: p.id_mnhn, name: p.nom_site, ...lighten(geometry) }))
      void kvSet(key, list)
      return list
    })()
    job.catch(() => shapes.delete(key))
    shapes.set(key, job)
  }
  return job
}

/** Les sites classés, nombreux et petits, n'apparaissent qu'à partir de ce zoom. */
const SITES_FROM = 10

/** Zones protégées qui touchent le cadre, avec leur règle. */
export async function zonesIn(box: Bbox, zoom: number): Promise<Zone[]> {
  const main: Kind[] = ['parc', 'nationale', 'regionale', ...(inCorsica(box) ? (['corse'] as const) : [])]
  const jobs = tilesFor(box, 7).flatMap((t) => main.map((k) => [k, t] as const))
  if (zoom >= SITES_FROM) jobs.push(...tilesFor(box, 9).map((t) => ['site', t] as const))
  const lists = await Promise.all(jobs.map(([k, t]) => shapesIn(k, t).then((list) => list.map((s) => ({ ...s, status: ruleOf(k, s.id).status })))))
  const byId = new Map(lists.flat().map((z) => [z.id, z]))
  return [...byId.values()].filter(({ bbox: b }) => b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1])
}
