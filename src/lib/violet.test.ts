import { describe, expect, it } from 'vitest'
import type { LngLat } from '../types'
import { printed, type Path } from './violet'

const SIZE = 512
const ZOOM = 15
const WORLD = 256 * 2 ** ZOOM
/** Un carré vers Font Turbat. Un pixel y fait 3,4 m. */
const LEFT = Math.round(((6.18 + 180) / 360) * WORLD)
const TOP = Math.round(((1 - Math.asinh(Math.tan((44.87 * Math.PI) / 180)) / Math.PI) / 2) * WORLD)

type Pixel = [number, number]
const place = ([x, y]: Pixel): LngLat => [
  ((LEFT + x) / WORLD) * 360 - 180,
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * (TOP + y)) / WORLD))) * 180) / Math.PI,
]
const path = (points: Pixel[], known = false): Path => ({ line: points.map(place), known })

const PURPLE = [200, 30, 160]
const PINK = [245, 160, 220]

/** Dessine des traits horizontaux, en tirets de 14 pixels séparés de 6, comme sur la TOP 25. */
function map(...strokes: { from: number; to: number; y: number; colour?: number[]; half?: number }[]) {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255)
  for (const { from, to, y, colour = PURPLE, half = 2 } of strokes)
    for (let x = from; x <= to; x++)
      if ((x - from) % 20 < 14) for (let dy = -half; dy <= half; dy++) rgba.set(colour, ((y + dy) * SIZE + x) * 4)
  return { rgba, size: SIZE, left: LEFT, top: TOP, zoom: ZOOM }
}
/** Début et fin de chaque sentier trouvé, en pixels. */
const spans = (lines: LngLat[][]) =>
  lines.map((l) => [l[0], l[l.length - 1]].map(([lng]) => Math.round(((lng + 180) / 360) * WORLD - LEFT)))

describe('printed', () => {
  it('retient le chemin imprimé en tirets violets, pas celui d’à côté', () => {
    const paths = [path([[100, 200], [400, 200]]), path([[100, 260], [400, 260]])]
    expect(spans(printed(paths, map({ from: 100, to: 400, y: 200 })))).toEqual([[100, 400]])
  })

  it('ne rend pas un sentier que la base connaît déjà', () => {
    expect(printed([path([[100, 200], [400, 200]], true)], map({ from: 100, to: 400, y: 200 }))).toEqual([])
  })

  it('ne garde que la partie balisée d’un long chemin', () => {
    const [[from, to]] = spans(printed([path([[20, 200], [480, 200]])], map({ from: 20, to: 250, y: 200 })))
    expect(from).toBe(20)
    expect(Math.abs(to - 250)).toBeLessThan(12)
  })

  it('écarte un symbole, trop court pour un sentier', () => {
    expect(printed([path([[100, 200], [400, 200]])], map({ from: 200, to: 232, y: 200 }))).toEqual([])
  })

  it('écarte le rose pâle des zones réglementées', () => {
    expect(printed([path([[100, 200], [400, 200]])], map({ from: 100, to: 400, y: 200, colour: PINK, half: 6 }))).toEqual([])
  })

  it('juge d’un seul tenant un sentier coupé en petits morceaux', () => {
    const paths = Array.from({ length: 10 }, (_, i) => path([[100 + i * 30, 200], [130 + i * 30, 200]]))
    expect(printed(paths, map({ from: 100, to: 400, y: 200 }))).toHaveLength(10)
  })

  it('comble un trou quand le chemin de la base s’écarte du trait', () => {
    const paths = [path([[40, 200], [200, 200]]), path([[200, 200], [215, 214], [285, 214], [300, 200]]), path([[300, 200], [460, 200]])]
    expect(spans(printed(paths, map({ from: 40, to: 460, y: 200 }))).sort((a, b) => a[0] - b[0])).toEqual([[40, 200], [200, 300], [300, 460]])
  })

  it('suit un sentier jusqu’au bord du carré', () => {
    const [[from, to]] = spans(printed([path([[-300, 200], [60, 200]])], map({ from: 0, to: 60, y: 200 })))
    expect(from).toBeLessThanOrEqual(0)
    expect(to).toBe(60)
  })
})
