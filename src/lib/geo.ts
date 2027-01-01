import type { LngLat } from '../types'

const R = 6371008.8
const rad = Math.PI / 180

export function distance(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * rad
  const dLng = (b[0] - a[0]) * rad
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

/** Projection locale en mètres, suffisante à l'échelle d'une étape. */
function project(p: LngLat, origin: LngLat): [number, number] {
  return [(p[0] - origin[0]) * rad * R * Math.cos(origin[1] * rad), (p[1] - origin[1]) * rad * R]
}

function segmentDistance(p: LngLat, a: LngLat, b: LngLat): { d: number; t: number } {
  const [bx, by] = project(b, a)
  const [px, py] = project(p, a)
  const len2 = bx * bx + by * by
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2))
  return { d: Math.hypot(px - t * bx, py - t * by), t }
}

/** Douglas-Peucker itératif, tolérance en mètres. */
export function simplify(line: LngLat[], tolerance: number): LngLat[] {
  if (line.length < 3) return line
  const keep = new Uint8Array(line.length)
  keep[0] = keep[line.length - 1] = 1
  const stack: [number, number][] = [[0, line.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    let worst = 0
    let index = -1
    for (let k = i + 1; k < j; k++) {
      const { d } = segmentDistance(line[k], line[i], line[j])
      if (d > worst) {
        worst = d
        index = k
      }
    }
    if (index > 0 && worst > tolerance) {
      keep[index] = 1
      stack.push([i, index], [index, j])
    }
  }
  return line.filter((_, k) => keep[k])
}

/** Ajoute des points pour qu'aucun segment ne dépasse `step` mètres. */
export function densify(line: LngLat[], step: number): LngLat[] {
  const out: LngLat[] = []
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]
    const b = line[i + 1]
    const n = Math.max(1, Math.ceil(distance(a, b) / step))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  if (line.length) out.push(line[line.length - 1])
  return out
}

export interface Nearest {
  index: number
  t: number
  distance: number
  point: LngLat
}

export function nearestOnLine(p: LngLat, line: LngLat[]): Nearest | null {
  let best: Nearest | null = null
  for (let i = 0; i < line.length - 1; i++) {
    const { d, t } = segmentDistance(p, line[i], line[i + 1])
    if (!best || d < best.distance) {
      const a = line[i]
      const b = line[i + 1]
      best = { index: i, t, distance: d, point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
    }
  }
  return best
}

export function bounds(points: LngLat[]): [LngLat, LngLat] | null {
  if (!points.length) return null
  let [w, s] = points[0]
  let [e, n] = points[0]
  for (const [x, y] of points) {
    w = Math.min(w, x)
    e = Math.max(e, x)
    s = Math.min(s, y)
    n = Math.max(n, y)
  }
  return [
    [w, s],
    [e, n],
  ]
}
