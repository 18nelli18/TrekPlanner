import type { LngLat } from '../types'

/**
 * La TOP 25 imprime en violet les itinéraires balisés, mais la base de l'IGN ne les connaît pas tous.
 * On cherche donc les chemins de la base qui passent sous un trait violet de la carte.
 */
export interface Path {
  line: LngLat[]
  /** Déjà connu comme balisé : il sert d'appui aux autres, sans être rendu. */
  known: boolean
}

/** Morceau carré de la TOP 25, `size` pixels de côté, dont le coin haut gauche est en (`left`, `top`) dans le monde au zoom `zoom`. */
export interface Print {
  rgba: ArrayLike<number>
  size: number
  left: number
  top: number
  zoom: number
}

/** Un point tous les deux pixels le long des chemins. */
const STEP = 2
/** Écart toléré, en pixels, entre un chemin et son trait violet. */
const CLOSE = 4
/** Les deux tracés s'écartent parfois d'une cinquantaine de mètres. On ne va si loin que pour combler un trou. */
const ASTRAY = 20
/** Demi-largeur, en pixels, du trait violet qu'un chemin retenu explique. */
const STROKE = 6
/** Le trait est en tirets : on juge la part de violet sur cette distance, en mètres, de chaque côté. */
const WINDOW = 70
/** Longueurs minimales, en mètres : un bout isolé, puis une impasse. En dessous, c'est un symbole ou un nom écrit en violet. */
const ALONE = 300
const SPUR = 150
const GAP_MAX = 1500

/** Le rose pâle est exclu : il borde les zones réglementées. */
const isPurple = (r: number, g: number, b: number) => g <= 110 && r - g >= 60 && b - g >= 45 && r >= 120 && Math.abs(r - b) <= 90

/** Élargit une tache de `radius` pixels. */
function swell(mask: Uint8Array, size: number, radius: number): Uint8Array {
  const far = radius + 1
  const across = new Uint8Array(mask.length)
  for (let y = 0; y < size; y++) {
    const row = y * size
    for (let x = 0, gap = far; x < size; x++) across[row + x] = gap = mask[row + x] ? 0 : Math.min(far, gap + 1)
    for (let x = size - 1, gap = far; x >= 0; x--) {
      gap = mask[row + x] ? 0 : Math.min(far, gap + 1)
      if (gap < across[row + x]) across[row + x] = gap
    }
  }
  const out = new Uint8Array(mask.length)
  for (let dy = -radius; dy <= radius; dy++) {
    const reach = Math.floor(Math.sqrt(radius * radius - dy * dy))
    for (let y = Math.max(0, -dy); y < Math.min(size, size - dy); y++) {
      const [to, from] = [y * size, (y + dy) * size]
      for (let x = 0; x < size; x++) if (across[from + x] <= reach) out[to + x] = 1
    }
  }
  return out
}

/** Bout de chemin dans le carré. Ses deux extrémités portent un nom : deux bouts qui le partagent se touchent. */
interface Piece {
  at: LngLat[]
  /** Pixel de chaque point. */
  px: Int32Array
  ends: [string, string]
  known: boolean
}

const EDGE = 'bord '
const LOOSE = 'bout '

function cut(paths: Path[], { size, left, top, zoom }: Print): Piece[] {
  const world = 256 * 2 ** zoom
  const project = ([lng, lat]: LngLat) => [
    ((lng + 180) / 360) * world - left,
    ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * world - top,
  ]
  const clamp = (v: number) => Math.max(0, Math.min(size - 1, Math.floor(v)))
  const pieces: Piece[] = []
  for (const { line, known } of paths) {
    const at: LngLat[] = []
    const xy: number[][] = []
    line.forEach((to, i) => {
      if (i) {
        const from = line[i - 1]
        const [a, b] = [project(from), project(to)]
        const n = Math.max(1, Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP))
        for (let k = 1; k < n; k++) {
          at.push([from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n])
          xy.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
        }
      }
      at.push(to)
      xy.push(project(to))
    })
    const inside = xy.map(([x, y]) => x >= 0 && y >= 0 && x < size && y < size)
    for (let i = 0; i < at.length; i++) {
      if (!inside[i]) continue
      let j = i
      while (j + 1 < at.length && inside[j + 1]) j++
      // Un point de plus de chaque côté : les bouts de deux carrés voisins se rejoignent.
      const [a, b] = [Math.max(0, i - 1), Math.min(at.length - 1, j + 1)]
      if (b > a)
        pieces.push({
          at: at.slice(a, b + 1),
          px: Int32Array.from(xy.slice(a, b + 1), ([x, y]) => clamp(y) * size + clamp(x)),
          ends: [i ? `${EDGE}${pieces.length}a` : at[0].join(), j < at.length - 1 ? `${EDGE}${pieces.length}b` : at[at.length - 1].join()],
          known,
        })
      i = j
    }
  }
  return pieces
}

interface Found {
  at: LngLat[]
  px: Int32Array
  ends: [string, string]
  metres: number
}

/** Parties d'un chemin où le violet couvre au moins la moitié du parcours. */
function stretches(piece: Piece, close: Uint8Array, step: number): [number, number][] {
  const n = piece.px.length
  const reach = Math.max(1, Math.round(WINDOW / step))
  const sum = new Int32Array(n + 1)
  piece.px.forEach((p, i) => (sum[i + 1] = sum[i] + close[p]))
  const covered = (i: number) => {
    const [a, b] = [Math.max(0, i - reach), Math.min(n, i + reach + 1)]
    return (sum[b] - sum[a]) * 2 >= b - a
  }
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    if (!covered(i)) continue
    let [a, b] = [i, i]
    while (b + 1 < n && covered(b + 1)) b++
    i = b
    while (a < b && !close[piece.px[a]]) a++
    while (b > a && !close[piece.px[b]]) b--
    // Tout près d'un croisement, on va jusqu'à lui.
    if (a * step <= 25) a = 0
    if ((n - 1 - b) * step <= 25) b = n - 1
    if ((b - a) * step >= 120 || b - a >= 0.8 * (n - 1)) out.push([a, b])
  }
  return out
}

const tally = (list: { ends: [string, string] }[]) => {
  const count = new Map<string, number>()
  for (const { ends } of list) for (const e of ends) count.set(e, (count.get(e) ?? 0) + 1)
  return count
}

/** Retire les impasses et les bouts isolés trop courts pour être des sentiers. */
function prune(found: Found[], anchors: Set<string>): Found[] {
  const held = (e: string) => anchors.has(e) || e.startsWith(EDGE)
  for (;;) {
    const count = tally(found)
    const touching = new Map<string, number[]>()
    found.forEach(({ ends }, i) => ends.forEach((e) => touching.set(e, [...(touching.get(e) ?? []), i])))
    const seen = new Set<number>()
    const drop = new Set<number>()
    found.forEach((start, i) => {
      if (seen.has(i)) return
      seen.add(i)
      const chain = [i]
      // D'un croisement à l'autre : un sentier coupé en petits morceaux se juge d'un seul tenant.
      const tips = start.ends.map((tip) => {
        for (let here = i; count.get(tip) === 2 && !held(tip); ) {
          const next = touching.get(tip)!.find((k) => k !== here)
          if (next === undefined || seen.has(next)) break
          seen.add(next)
          chain.push(next)
          here = next
          tip = found[next].ends[found[next].ends[0] === tip ? 1 : 0]
        }
        return tip
      })
      const open = tips.filter((t) => count.get(t) === 1 && !held(t)).length
      const metres = chain.reduce((sum, k) => sum + found[k].metres, 0)
      if (metres < (open === 2 ? ALONE : open ? SPUR : 0)) chain.forEach((k) => drop.add(k))
    })
    if (!drop.size) break
    found = found.filter((_, i) => !drop.has(i))
  }

  const parent = new Map<string, string>()
  const root = (e: string): string => {
    while (parent.has(e)) e = parent.get(e)!
    return e
  }
  for (const { ends: [a, b] } of found) if (root(a) !== root(b)) parent.set(root(a), root(b))
  const metres = new Map<string, number>()
  const safe = new Set<string>()
  for (const f of found) {
    const r = root(f.ends[0])
    metres.set(r, (metres.get(r) ?? 0) + f.metres)
    if (f.ends.some(held)) safe.add(r)
  }
  return found.filter((f) => safe.has(root(f.ends[0])) || metres.get(root(f.ends[0]))! >= ALONE)
}

/** Parties de ces chemins que la TOP 25 imprime en violet et que la base ne donne pas comme balisées. */
export function printed(paths: Path[], print: Print): LngLat[][] {
  const { rgba, size, top, zoom } = print
  const purple = new Uint8Array(size * size)
  for (let i = 0; i < purple.length; i++) if (isPurple(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])) purple[i] = 1
  if (!purple.includes(1)) return []

  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (top + size / 2)) / (256 * 2 ** zoom))))
  const step = (STEP * 40075016.7 * Math.cos(lat)) / (256 * 2 ** zoom)
  const pieces = cut(paths, print)
  const known = pieces.filter((p) => p.known)
  const others = pieces.filter((p) => !p.known)

  const close = swell(purple, size, CLOSE)
  const matched = new Set<Piece>()
  const found = others.flatMap((piece, i) => stretches(piece, close, step).map(([a, b]): Found => {
    matched.add(piece)
    return {
      at: piece.at.slice(a, b + 1),
      px: piece.px.slice(a, b + 1),
      ends: [a ? `${LOOSE}${i} ${a}` : piece.ends[0], b < piece.px.length - 1 ? `${LOOSE}${i} ${b}` : piece.ends[1]],
      metres: (b - a) * step,
    }
  }))

  // Le violet qui reste sans chemin : un tracé décalé peut l'expliquer, s'il comble un trou entre deux bouts trouvés.
  const drawn = new Uint8Array(size * size)
  for (const { px } of [...known, ...found]) for (const p of px) drawn[p] = 1
  const explained = swell(drawn, size, STROKE)
  const around = swell(purple.map((v, i) => (explained[i] ? 0 : v)), size, ASTRAY)
  const count = tally([...known, ...found])
  for (const piece of others) {
    const metres = (piece.px.length - 1) * step
    const [a, b] = piece.ends.map((e) => count.get(e) ?? 0)
    if (matched.has(piece) || metres < 40 || metres > GAP_MAX || !a || !b || Math.min(a, b) > 1) continue
    if (piece.px.reduce((sum, p) => sum + around[p], 0) >= 0.75 * piece.px.length) found.push({ ...piece, metres })
  }

  return prune(found, new Set(known.flatMap((p) => p.ends))).map((f) => f.at)
}
