/**
 * Symboles de carte. Les couleurs suivent la signalisation routière française :
 * brun pour ce qui se visite et où l'on dort, bleu pour les transports.
 */
export const BROWN = '#6b3d1c'
export const BLUE = '#0b5cab'
export const WATER = '#1f8fce'
export const RED = '#c4161c'

const fill = (d: string) => `<path d="${d}" fill="#fff" fill-rule="evenodd"/>`
const line = (d: string, w = 1.9) =>
  `<path d="${d}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const dot = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`

export const GLYPHS: Record<string, { color: string; body: string }> = {
  garde: { color: BROWN, body: fill('M12 3.6 2.9 11.2h2.6v8.6h4.4v-5.2h4.2v5.2h4.4v-8.6h2.6z') },
  cabane: { color: BROWN, body: line('M3.4 11.8 12 4.7l8.6 7.1M6 10.2v9h12v-9') },
  gite: { color: BROWN, body: line('M3.5 6v13M3.5 15.8h17V19M20.5 15.8v-2.6a2.6 2.6 0 0 0-2.6-2.6H11v5.2') + dot(7.3, 11.8, 1.9) },
  eau: { color: WATER, body: fill('M12 3.3c3.4 4.2 6 7.4 6 10.8a6 6 0 0 1-12 0c0-3.4 2.6-6.6 6-10.8z') },
  danger: { color: RED, body: fill('M10.5 4.5h3L13 14h-2z') + dot(12, 18, 1.7) },
  train: {
    color: BLUE,
    body:
      fill('M7.5 3.5h9A2.5 2.5 0 0 1 19 6v8.5a2.5 2.5 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 14.500V6a2.500 2.500 0 0 1 2.500-2.500zM7.500 6.500v5h9v-5z') +
      line('M8.300 17.500 6.500 20.500M15.700 17.500l1.800 3', 1.7),
  },
  car: {
    color: BLUE,
    body: fill('M6 4h12a1.8 1.8 0 0 1 1.8 1.800V17a1 1 0 0 1-1 1H18v2.500h-3V18H9v2.500H6V18h-.8a1 1 0 0 1-1-1V5.800A1.800 1.800 0 0 1 6 4zM6.500 7v5.500h11V7z'),
  },
  cable: {
    color: BLUE,
    body: line('M3 6.4 21 3.6M12 5.2v4.300', 1.7) + fill('M7.5 9.300h9a1.500 1.500 0 0 1 1.500 1.500v7.400a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-7.400a1.500 1.500 0 0 1 1.500-1.500zM8 11.500V15h3.200v-3.500zM12.800 11.500V15H16v-3.500z'),
  },
  bateau: {
    color: BLUE,
    body: fill('M10.800 3.500h2.400v2.800h3.300v5.100l4 1.500-2.300 5.600H5.800l-2.300-5.600 4-1.500V6.300h3.300zM9.500 8.300v2.300l2.500-.9 2.500.9V8.300z') + line('M4 21h16', 1.6),
  },
}

export function symbolSvg(id: string, size = 24, faded = false): string {
  const g = GLYPHS[id]
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-1.5 -1.5 27 27"${faded ? ' opacity=".55"' : ''}>` +
    `<rect x="-1.5" y="-1.5" width="27" height="27" rx="4.5" fill="#fff"/><rect width="24" height="24" rx="3.2" fill="${g.color}"/>${g.body}` +
    `${faded ? '<path d="M1 23 23 1" stroke="#fff" stroke-width="2.5"/>' : ''}</svg>`
  )
}

export async function rasterize(svg: string, px: number): Promise<ImageData> {
  const img = new Image(px, px)
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const c = document.createElement('canvas')
  c.width = c.height = px
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, px, px)
  return ctx.getImageData(0, 0, px, px)
}
