import type { LngLat, Pace } from '../types'
import { distance } from './geo'

/** Fenêtre de lissage et seuil : le MNT au mètre invente du dénivelé dès que le tracé frôle un talus. */
const SMOOTH_M = 60
const THRESHOLD_M = 5
const TIME_CHUNK_M = 200

export function cumulative(coords: LngLat[]): number[] {
  const d = [0]
  for (let i = 1; i < coords.length; i++) d.push(d[i - 1] + distance(coords[i - 1], coords[i]))
  return d
}

/** Moyenne pondérée (triangle) sur une fenêtre de distance. Les extrémités sont conservées. */
export function smooth(d: number[], ele: number[], radius = SMOOTH_M): number[] {
  const n = ele.length
  const out = new Array<number>(n)
  let lo = 0
  for (let i = 0; i < n; i++) {
    while (d[i] - d[lo] > radius) lo++
    let sum = 0
    let weight = 0
    for (let k = lo; k < n && d[k] - d[i] <= radius; k++) {
      const w = 1 - Math.abs(d[k] - d[i]) / (radius + 1)
      sum += ele[k] * w
      weight += w
    }
    out[i] = sum / weight
  }
  if (n) {
    out[0] = ele[0]
    out[n - 1] = ele[n - 1]
  }
  return out
}

/** Dénivelés cumulés avec hystérésis : on ne compte une inversion de pente qu'au-delà du seuil. */
export function ascent(ele: number[], threshold = THRESHOLD_M): { up: number; down: number } {
  let up = 0
  let down = 0
  let ref = ele[0] ?? 0
  let ext = ref
  let dir = 0
  for (const e of ele) {
    if (dir >= 0 && e > ext) ext = e
    else if (dir <= 0 && e < ext) ext = e
    if (dir === 0) {
      if (Math.abs(e - ref) >= threshold) {
        dir = e > ref ? 1 : -1
        ext = e
      } else ext = ref
    } else if (dir === 1 && ext - e >= threshold) {
      up += ext - ref
      ref = ext
      ext = e
      dir = -1
    } else if (dir === -1 && e - ext >= threshold) {
      down += ref - ext
      ref = ext
      ext = e
      dir = 1
    }
  }
  if (dir === 1) up += ext - ref
  if (dir === -1) down += ref - ext
  return { up, down }
}

/**
 * Durée de marche selon la norme DIN 33466 (celle des poteaux alpins) :
 * la plus longue des deux composantes, horizontale et verticale, plus la moitié de l'autre.
 */
export function walkingHours(dist: number, up: number, down: number, pace: Pace): number {
  const h = dist / 1000 / pace.flat
  const v = up / pace.up + down / pace.down
  return Math.max(h, v) + Math.min(h, v) / 2
}

/** Heures de marche cumulées en chaque point, calculées par tronçons de 200 m. */
export function cumulativeHours(d: number[], ele: number[], pace: Pace): number[] {
  const n = d.length
  const t = new Array<number>(n).fill(0)
  let i = 0
  while (i < n - 1) {
    let j = i + 1
    while (j < n - 1 && d[j] - d[i] < TIME_CHUNK_M) j++
    const { up, down } = ascent(ele.slice(i, j + 1), 0.5)
    const dist = d[j] - d[i]
    const hours = walkingHours(dist, up, down, pace)
    for (let k = i + 1; k <= j; k++) t[k] = t[i] + (dist > 0 ? (hours * (d[k] - d[i])) / dist : 0)
    i = j
  }
  return t
}

/** Pente lissée, en pourcentage, au point i. */
export function slopeAt(d: number[], ele: number[], i: number, reach = 60): number {
  let a = i
  let b = i
  while (a > 0 && d[i] - d[a] < reach) a--
  while (b < d.length - 1 && d[b] - d[i] < reach) b++
  const run = d[b] - d[a]
  return run > 0 ? ((ele[b] - ele[a]) / run) * 100 : 0
}

export function indexAtDistance(d: number[], x: number): number {
  let lo = 0
  let hi = d.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (d[mid] < x) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && x - d[lo - 1] < d[lo] - x) return lo - 1
  return lo
}
