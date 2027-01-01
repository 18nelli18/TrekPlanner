import type { LngLat } from '../types'
import { simplify } from '../lib/geo'
import { kvGet, kvSet } from '../lib/kv'
import { queue } from '../lib/net'
import { bySquare, MONTH, type Trail } from '../lib/sentiers'
import { TOP25, tileUrl, type Bbox } from '../lib/tiles'
import { features } from '../lib/wfs'
import type { Path, Print } from '../lib/violet'
import { load, missing, picture } from './fonds'

/** Niveau des carrés que l'on charge, et niveau des tuiles où le violet se lit bien. Plus loin, les tirets se fondent dans le décor. */
const SQUARE = 13
const DETAIL = 15
const SIDE = 2 ** (DETAIL - SQUARE)
const TILE = 256
/** Aucun sentier balisé ne passe là. */
const NO_WALK = "nature NOT IN ('Type autoroutier','Bretelle','Route à 2 chaussées','Bac ou liaison maritime')"

const gently = queue(16)

/** La TOP 25 de ce carré, ou null si la carte n'y va pas. */
async function printOf(id: string): Promise<Print | null> {
  const [, x, y] = id.split('/').map(Number)
  const size = SIDE * TILE
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Dessin impossible')
  let any = false
  await Promise.all(Array.from({ length: SIDE * SIDE }, async (_, n) => {
    const [dx, dy] = [n % SIDE, Math.floor(n / SIDE)]
    try {
      const image = await gently(() => load(tileUrl(TOP25, [DETAIL, x * SIDE + dx, y * SIDE + dy].join('/'))).then(picture))
      ctx.drawImage(image, dx * TILE, dy * TILE, TILE, TILE)
      any = true
    } catch (e) {
      if (!missing(e)) throw e
    }
  }))
  return any ? { rgba: ctx.getImageData(0, 0, size, size).data, size, left: x * size, top: y * size, zoom: DETAIL } : null
}

const waiting = new Map<number, { done: (lines: LngLat[][]) => void; fail: (e: Error) => void }>()
let worker: Worker | null = null
let count = 0

function read(paths: Path[], print: Print): Promise<LngLat[][]> {
  if (!worker) {
    worker = new Worker(new URL('./violet.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ id: number; lines: LngLat[][] }>) => {
      waiting.get(data.id)?.done(data.lines)
      waiting.delete(data.id)
    }
    worker.onerror = () => {
      waiting.forEach(({ fail }) => fail(new Error('Lecture de la carte impossible')))
      waiting.clear()
      worker = null
    }
  }
  const id = ++count
  return new Promise((done, fail) => {
    waiting.set(id, { done, fail })
    worker!.postMessage({ id, paths, print })
  })
}

async function square(id: string, box: Bbox): Promise<Trail[]> {
  const key = `violet:${id}`
  const saved = await kvGet<LngLat[][]>(key, MONTH)
  let lines = saved
  if (!lines) {
    const pieces = await features<{ cpx_nature_itineraire_autre: string | null }, { coordinates: number[][] }>(
      'BDTOPO_V3:troncon_de_route',
      `${NO_WALK} AND BBOX(geometrie,${box.map((v) => v.toFixed(5)).join(',')},'EPSG:4326')`,
      { fields: 'cpx_nature_itineraire_autre,geometrie', count: 5000 },
    )
    const print = pieces.length ? await printOf(id) : null
    const paths = pieces.map(({ properties, geometry }): Path => ({
      line: geometry.coordinates.map(([x, y]): LngLat => [x, y]),
      known: !!properties.cpx_nature_itineraire_autre?.includes('pédestre'),
    }))
    lines = print ? (await read(paths, print)).map((l) => simplify(l, 3).map(([x, y]): LngLat => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5])) : []
    void kvSet(key, lines)
  }
  return lines.length ? [{ names: [], lines }] : []
}

/** Sentiers balisés que seule la TOP 25 connaît : on les lit sur la carte, ils n'ont donc pas de nom. */
export const printedIn = bySquare(SQUARE, square)
