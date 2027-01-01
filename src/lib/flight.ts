import type { LngLat } from '../types'
import type { Day } from './itinerary'
import { distance } from './geo'
import { indexAtDistance, smooth } from './profile'

/** Le tracé préparé pour être survolé : des points réguliers, et le chemin adouci que suit la caméra. */
export interface Flight {
  total: number
  /** Mètres entre deux points. */
  step: number
  at: LngLat[]
  /** Ce que vise la caméra : le tracé sans ses lacets, et son altitude. */
  aim: LngLat[]
  ele: number[]
  /** Cap en degrés, continu : il dépasse 360 plutôt que de faire un tour complet à l'envers. */
  bearing: number[]
  /** Recul de la caméra, en mètres. Une grande rando se regarde de plus loin, et défile plus vite. */
  back: number
  days: { day: Day; from: number }[]
}

/** Secondes pour parcourir la distance de recul : l'œil a le temps de voir venir le relief. */
const PER_BACK = 15
const DEGREES = 111_320

export const pace = (f: Flight) => f.back / PER_BACK

/** `smooth` garde les deux extrémités telles quelles : la caméra y ferait un saut. Elles suivent ici leur voisine. */
function even(d: number[], values: number[], radius: number): number[] {
  const out = smooth(d, values, radius)
  out[0] = out[1]
  out[out.length - 1] = out[out.length - 2]
  return out
}

export function buildFlight(all: Day[]): Flight | null {
  const walked = all.filter((d) => d.coords.length > 1 && d.distance > 0)
  const total = walked.reduce((a, d) => a + d.distance, 0)
  if (total < 50) return null
  let sum = 0
  const days = walked.map((day) => {
    const from = sum
    sum += day.distance
    return { day, from }
  })
  const n = Math.max(2, Math.min(4000, Math.ceil(total / 20)))
  const step = total / n
  const d = Array.from({ length: n + 1 }, (_, i) => i * step)
  const at: LngLat[] = []
  const raw: number[] = []
  let k = 0
  let i = 0
  for (const m of d) {
    while (k < days.length - 1 && m >= days[k].from + days[k].day.distance) {
      k++
      i = 0
    }
    const { day, from } = days[k]
    const x = Math.min(m - from, day.distance)
    while (i < day.d.length - 2 && day.d[i + 1] < x) i++
    const t = Math.max(0, Math.min(1, (x - day.d[i]) / (day.d[i + 1] - day.d[i] || 1)))
    const mix = (a: number, b: number) => a + (b - a) * t
    at.push([mix(day.coords[i][0], day.coords[i + 1][0]), mix(day.coords[i][1], day.coords[i + 1][1])])
    raw.push(mix(day.ele[i], day.ele[i + 1]))
  }

  const back = Math.max(1200, Math.min(3200, 1200 + total * 0.04))
  const soft = (radius: number) => {
    const r = Math.min(radius, total / 4)
    const [x, y] = [0, 1].map((c) => even(d, at.map((p) => p[c]), r))
    return x.map((lng, j): LngLat => [lng, y[j]])
  }
  const aim = soft(back * 0.2)
  // Le cap suit l'allure générale du chemin, loin devant, pour que les lacets ne fassent pas tourner la tête.
  const course = soft(back * 0.45)
  const ahead = Math.max(1, Math.round((back * 0.5) / step))
  const behind = Math.round(ahead / 2)
  const turns: number[] = []
  for (let j = 0; j <= n; j++) {
    const [a, b] = [course[Math.max(0, j - behind)], course[Math.min(n, j + ahead)]]
    const before = turns[j - 1]
    const heading = (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI
    // Un aller-retour se croise lui-même : à ce moment-là, la direction ne veut rien dire, on garde la précédente.
    if (before !== undefined && distance(a, b) < back * 0.05) turns.push(before)
    else turns.push(before === undefined ? heading : before + ((((heading - before) % 360) + 540) % 360) - 180)
  }
  return { total, step, at, aim, ele: even(d, raw, Math.min(back * 0.2, total / 4)), bearing: even(d, turns, Math.min(back * 0.6, total / 4)), back, days }
}

export interface Moment {
  at: LngLat
  aim: LngLat
  ele: number
  bearing: number
  day: Day
  /** Point du jour le plus proche, comme le curseur du profil. */
  i: number
}

/** Où l'on en est après `m` mètres. */
export function moment(f: Flight, m: number): Moment {
  const x = Math.max(0, Math.min(f.total, m)) / f.step
  const j = Math.min(f.at.length - 2, Math.floor(x))
  const mix = (a: number, b: number) => a + (b - a) * (x - j)
  const spot = (line: LngLat[]): LngLat => [mix(line[j][0], line[j + 1][0]), mix(line[j][1], line[j + 1][1])]
  const { day, from } = f.days[Math.max(0, f.days.findLastIndex((d) => d.from <= m))]
  return { at: spot(f.at), aim: spot(f.aim), ele: mix(f.ele[j], f.ele[j + 1]), bearing: mix(f.bearing[j], f.bearing[j + 1]), day, i: indexAtDistance(day.d, m - from) }
}

/** Le lieu à `metres` de là, dans cette direction. */
export function offset([lng, lat]: LngLat, bearing: number, metres: number): LngLat {
  const a = (bearing * Math.PI) / 180
  return [lng + (Math.sin(a) * metres) / (DEGREES * Math.cos((lat * Math.PI) / 180)), lat + (Math.cos(a) * metres) / DEGREES]
}

/** Où regarder le sol entre la personne (0) et la caméra (1) : serré près d'elle, là où un simple talus suffit à la cacher. */
const SHARES = [0.02, 0.04, 0.08, 0.13, 0.2, 0.3, 0.45, 0.6, 0.8, 1]

/**
 * Hauteur à donner à la caméra, au-dessus du lieu visé, pour que le relief ne cache pas la personne.
 * `ground` donne l'altitude du sol entre elle et l'aplomb de la caméra, ou null s'il n'est pas encore chargé.
 */
export function clearance(level: number, aim: number, walker: number, ground: (share: number) => number | null, margin: number): number {
  let need = level
  for (const share of SHARES) {
    const g = ground(share)
    if (g !== null) need = Math.max(need, (g - walker) / share + walker - aim + margin)
  }
  return need
}

/** Écarts possibles autour de l'axe du chemin, en degrés. */
const SWINGS = [0, -35, 35, -65, 65]

/**
 * De quel côté se mettre : droit derrière si la vue est libre, sinon là où il faut le moins monter.
 * S'écarter et changer de côté ont un prix, pour que la caméra n'hésite pas.
 */
export function bestSwing(level: number, now: number, need: (swing: number) => number): { swing: number; height: number } {
  let best = { swing: 0, height: level }
  let least = Infinity
  for (const swing of SWINGS) {
    const height = need(swing)
    const cost = height / level + Math.abs(swing) / 120 + Math.abs(swing - now) / 150
    if (cost < least) {
      least = cost
      best = { swing, height }
    }
  }
  // Au pied d'une paroi, mieux vaut en perdre un peu que regarder la carte à la verticale.
  return { swing: best.swing, height: Math.min(best.height, level * 2.8) }
}
