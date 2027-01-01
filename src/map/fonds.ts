import { addProtocol } from 'maplibre-gl'
import { cutOut, EVERYWHERE, extentOf, glance, MARGIN, NOWHERE, placeOf, SCOUT, scoutOf, SIZE, WIDE, type Extent } from '../lib/coverage'
import { HttpError, queue, retry } from '../lib/net'
import { ABROAD, MAPS, PLAN, TOP25, tileUrl } from '../lib/tiles'

export const PLAN_TILES = 'plan://{z}/{x}/{y}'
export const TOP25_TILES = 'top25://{z}/{x}/{y}'
/** Un réseau trop faible ne répond ni oui ni non : passé ce délai, on fait sans lui. */
const PATIENCE = 10000
/** À partir de ce zoom, le Plan IGN n'a presque plus rien à montrer à l'étranger. */
const PLAN_HOLLOW = 14

/** Tuile du Plan IGN gardée avec une rando téléchargée. */
const kept = async (id: string) =>
  typeof caches === 'undefined' ? undefined : caches.match(tileUrl(PLAN, id), { cacheName: MAPS }).catch(() => undefined)

export const load = (url: string, signal?: AbortSignal, patience = PATIENCE): Promise<Response> =>
  retry(async () => {
    const timeout = AbortSignal.timeout(patience)
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    if (!res.ok) throw new HttpError(res.status)
    return res
  })

export const missing = (e: unknown) => e instanceof HttpError && e.status === 404

/** OpenTopoMap tourne sur un petit serveur : peu de demandes à la fois. */
const gently = queue(6)
const abroad = (id: string, signal: AbortSignal) => gently(() => load(tileUrl(ABROAD, id), signal))

function canvas(size = SIZE) {
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Dessin impossible')
  return ctx
}

export const picture = async (res: Response) => createImageBitmap(await res.blob())

function pixels(image: ImageBitmap): ImageData {
  const ctx = canvas()
  ctx.drawImage(image, 0, 0, SIZE, SIZE)
  return ctx.getImageData(0, 0, SIZE, SIZE)
}

/** Ne fait le travail qu'une fois par clé, sauf s'il a échoué. */
function once<T>(make: (key: string) => Promise<T>) {
  const jobs = new Map<string, Promise<T>>()
  return (key: string) => {
    let job = jobs.get(key)
    if (!job) {
      job = make(key)
      jobs.set(key, job)
      job.catch(() => jobs.delete(key))
    }
    return job
  }
}

/** Petite tuile TOP 25 où l'on regarde si la carte s'arrête ; null si l'IGN n'en a pas. */
const scout = once((key) =>
  load(tileUrl(TOP25, key), undefined, 4000).then(picture, (e) => {
    if (missing(e)) return null
    throw e
  }),
)

const extentAt = once(async (key): Promise<Extent> => {
  const own = await scout(key)
  const first = own ? glance(pixels(own).data) : 'dehors'
  if (first !== 'bord') return first === 'dehors' ? NOWHERE : EVERYWHERE
  const [z, x, y] = key.split('/').map(Number)
  const ctx = canvas(WIDE)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, WIDE, WIDE)
  await Promise.all([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map(async (dy) => {
    const image = await scout([z, x + dx, y + dy].join('/'))
    if (image) ctx.drawImage(image, MARGIN + dx * SIZE, MARGIN + dy * SIZE, SIZE, SIZE)
  })))
  return extentOf(ctx.getImageData(0, 0, WIDE, WIDE).data)
})
/** Étendue de la TOP 25 autour de cette tuile, ou null si l'on n'a pas pu la lire. */
const extentFor = (id: string): Promise<Extent | null> => extentAt(scoutOf(id)).catch(() => null)

/** Tuile à cheval sur le bord : la TOP 25 découpée, posée sur OpenTopoMap. */
async function stitch(top: Response, extent: Extent, id: string, signal: AbortSignal): Promise<ImageBitmap> {
  const [under, over] = await Promise.all([abroad(id, signal).then(picture), picture(top).then(pixels)])
  cutOut(over.data, extent, id)
  const ctx = canvas()
  ctx.drawImage(under, 0, 0, SIZE, SIZE)
  ctx.drawImage(await createImageBitmap(over), 0, 0)
  return createImageBitmap(ctx.canvas)
}

async function top25(id: string, signal: AbortSignal): Promise<ArrayBuffer | ImageBitmap> {
  const extent = Number(id.split('/')[0]) > SCOUT ? await extentFor(id) : null
  const place = extent ? placeOf(extent, id) : 'dedans'
  if (place === 'dehors') return (await abroad(id, signal)).arrayBuffer()
  let res: Response
  try {
    res = await load(tileUrl(TOP25, id), signal)
  } catch (e) {
    if (missing(e)) return (await abroad(id, signal)).arrayBuffer()
    throw e
  }
  if (place === 'dedans') return res.arrayBuffer()
  const plain = res.clone()
  return stitch(res, extent!, id, signal).catch(() => plain.arrayBuffer())
}

async function plan(id: string, signal: AbortSignal): Promise<ArrayBuffer> {
  if (Number(id.split('/')[0]) >= PLAN_HOLLOW) {
    const extent = await extentFor(id)
    if (extent && placeOf(extent, id) === 'dehors') return (await abroad(id, signal)).arrayBuffer()
  }
  try {
    return await (await load(tileUrl(PLAN, id), signal)).arrayBuffer()
  } catch (e) {
    if (missing(e)) return (await abroad(id, signal)).arrayBuffer()
    throw e
  }
}

/** Plan IGN : la tuile téléchargée s'il y en a une, sinon le réseau. */
addProtocol('plan', async ({ url }, { signal }) => {
  const id = url.slice('plan://'.length)
  return { data: await ((await kept(id))?.arrayBuffer() ?? plan(id, signal)) }
})

/** TOP 25 : toujours par le réseau. S'il ne suit pas, la tuile du Plan IGN prend sa place. */
addProtocol('top25', async ({ url }, { signal }) => {
  const id = url.slice('top25://'.length)
  try {
    return { data: await top25(id, signal) }
  } catch (e) {
    const spare = signal.aborted ? undefined : await kept(id)
    if (!spare) throw e
    return { data: await spare.arrayBuffer() }
  }
})
