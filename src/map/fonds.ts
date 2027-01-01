import { addProtocol } from 'maplibre-gl'
import { MAPS, PLAN, TOP25, tileUrl } from '../lib/tiles'

export const PLAN_TILES = 'plan://{z}/{x}/{y}'
export const TOP25_TILES = 'top25://{z}/{x}/{y}'
/** Un réseau trop faible ne répond ni oui ni non : passé ce délai, on fait sans lui. */
const PATIENCE = 10000

/** Tuile du Plan IGN gardée avec une rando téléchargée. */
const kept = async (id: string) =>
  typeof caches === 'undefined' ? undefined : caches.match(tileUrl(PLAN, id), { cacheName: MAPS }).catch(() => undefined)

async function load(url: string, signal: AbortSignal): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(PATIENCE)]) })
  if (!res.ok) throw new Error(`IGN : ${res.status}`)
  return res
}

/** Plan IGN : la tuile téléchargée s'il y en a une, sinon le réseau. */
addProtocol('plan', async ({ url }, { signal }) => {
  const id = url.slice('plan://'.length)
  const res = (await kept(id)) ?? (await load(tileUrl(PLAN, id), signal))
  return { data: await res.arrayBuffer() }
})

/** TOP 25 : toujours par le réseau. S'il ne suit pas, la tuile du Plan IGN prend sa place. */
addProtocol('top25', async ({ url }, { signal }) => {
  const id = url.slice('top25://'.length)
  try {
    return { data: await (await load(tileUrl(TOP25, id), signal)).arrayBuffer() }
  } catch (e) {
    const spare = signal.aborted ? undefined : await kept(id)
    if (!spare) throw e
    return { data: await spare.arrayBuffer() }
  }
})
