import { addProtocol } from 'maplibre-gl'

const HOST = 'https://tile.waymarkedtrails.org/hiking/'
/** Rouge des tronçons entre deux poteaux, que Waymarked Trails met à part des sentiers locaux. */
const PIECE = [0xcc, 0x1f, 0x0c]
/** Violet des sentiers locaux. */
const LOCAL = [0x7e, 0x32, 0xc6]

/** Peint ces tronçons comme les autres sentiers locaux : même réseau, même couleur. */
export function recolour(px: Uint8ClampedArray) {
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue
    // Sur les bords presque transparents, la couleur relue est moins précise.
    const slack = px[i + 3] < 80 ? 26 : 11
    if (PIECE.every((c, k) => Math.abs(px[i + k] - c) <= slack)) for (let k = 0; k < 3; k++) px[i + k] = LOCAL[k]
  }
}

/** Borde les sentiers locaux d'un liseré blanc : sur la vue aérienne, le violet seul se perd dans la forêt. */
export function outline(px: Uint8ClampedArray, width: number) {
  const local: number[] = []
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 110 && LOCAL.every((c, k) => Math.abs(px[i + k] - c) <= 6)) local.push(i / 4)
  for (const p of local)
    for (const dy of [-1, 0, 1])
      for (const dx of [-1, 0, 1]) {
        const x = (p % width) + dx
        const i = (p + dy * width + dx) * 4
        if (x < 0 || x >= width || i < 0 || i >= px.length || px[i + 3] > 110) continue
        px.set([255, 255, 255, 190], i)
      }
}

export const BALISES = 'balises://{z}/{x}/{y}.png'

addProtocol('balises', async ({ url }, { signal }) => {
  const res = await fetch(HOST + url.slice('balises://'.length), { signal })
  if (!res.ok) throw new Error(`Waymarked Trails : ${res.status}`)
  const image = await createImageBitmap(await res.blob())
  const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const tile = ctx.getImageData(0, 0, image.width, image.height)
  recolour(tile.data)
  outline(tile.data, tile.width)
  return { data: await createImageBitmap(tile) }
})
