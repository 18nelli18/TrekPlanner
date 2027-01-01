/**
 * La TOP 25 s'arrête un peu après la frontière. Au-delà, l'IGN renvoie du blanc, ou rien.
 * Une tuile de ce zoom suffit pour voir où : le hors-carte y fait de grandes taches toutes blanches.
 */
export const SCOUT = 10
export const SIZE = 256
/** Près d'un bord, on regarde aussi un peu autour de la tuile : une tache peut la dépasser. */
export const MARGIN = 16
export const WIDE = SIZE + 2 * MARGIN
/** Plus petite, en pixels, ou entourée de carte, une tache blanche est un champ ou un glacier. */
const SMALL = 60
/** Longueur de clair, sur un côté de la tuile, à partir de laquelle un bord de carte est possible. */
const RUN = 24
/** L'ombrage de l'IGN déborde un peu de la carte : un gris clair, sur quelques pixels. */
const HAZE = 8

type Pixels = ArrayLike<number>
/** Pour chaque pixel : 0 sur la carte, 1 tout près du bord, 2 hors de la carte. */
export type Extent = Uint8Array
export const EVERYWHERE: Extent = new Uint8Array(SIZE * SIZE)
export const NOWHERE: Extent = new Uint8Array(SIZE * SIZE).fill(2)

const light = (rgba: Pixels, i: number, from: number, spread: number) => {
  const [r, g, b] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
  const low = Math.min(r, g, b)
  return low >= from && Math.max(r, g, b) - low <= spread
}
const white = (rgba: Pixels, i: number) => light(rgba, i, 250, 5)
const pale = (rgba: Pixels, i: number) => light(rgba, i, 200, 16)

/** Premier coup d'œil à une tuile de zoom `SCOUT` : le plus souvent, il suffit. */
export function glance(rgba: Pixels): 'dedans' | 'dehors' | 'bord' {
  let n = 0
  while (n < SIZE * SIZE && white(rgba, n)) n++
  if (n === SIZE * SIZE) return 'dehors'
  const last = SIZE - 1
  for (const at of [(k: number) => k, (k: number) => last * SIZE + k, (k: number) => k * SIZE, (k: number) => k * SIZE + last])
    for (let k = 0, run = 0; k < SIZE; k++) {
      run = pale(rgba, at(k)) ? run + 1 : 0
      if (run >= RUN) return 'bord'
    }
  return 'dedans'
}

/** Étendue de la carte, lue dans les pixels d'une tuile de zoom `SCOUT` et de sa marge. */
export function extentOf(rgba: Pixels): Extent {
  const count = WIDE * WIDE
  const around = (i: number) => {
    const x = i % WIDE
    return [x > 0 ? i - 1 : -1, x < WIDE - 1 ? i + 1 : -1, i - WIDE, i + WIDE].filter((j) => j >= 0 && j < count)
  }
  const blank = new Uint8Array(count)
  const seen = new Uint8Array(count)
  let front: number[] = []
  for (let start = 0; start < count; start++) {
    if (seen[start] || !white(rgba, start)) continue
    const patch = [start]
    let open = false
    seen[start] = 1
    for (let n = 0; n < patch.length; n++) {
      const sides = around(patch[n])
      if (sides.length < 4) open = true
      for (const j of sides) {
        if (seen[j] || !white(rgba, j)) continue
        seen[j] = 1
        patch.push(j)
      }
    }
    if (!open || patch.length < SMALL) continue
    for (const i of patch) blank[i] = 1
    front.push(...patch)
  }
  for (let n = 0; n < HAZE; n++) {
    const next: number[] = []
    for (const i of front)
      for (const j of around(i)) {
        if (blank[j] || !pale(rgba, j)) continue
        blank[j] = 1
        next.push(j)
      }
    front = next
  }
  return EVERYWHERE.map((_, i) => {
    const x = (i % SIZE) + MARGIN
    const y = Math.floor(i / SIZE) + MARGIN
    const own = blank[y * WIDE + x]
    for (let v = y - 1; v <= y + 1; v++) for (let u = x - 1; u <= x + 1; u++) if (blank[v * WIDE + u] !== own) return 1
    return own * 2
  })
}

const parse = (id: string) => id.split('/').map(Number) as [z: number, x: number, y: number]

/** Tuile de zoom `SCOUT` qui contient celle-ci. */
export function scoutOf(id: string): string {
  const [z, x, y] = parse(id)
  return [SCOUT, x >> (z - SCOUT), y >> (z - SCOUT)].join('/')
}

/** Coin de la tuile dans l'étendue, et nombre de ses pixels pour un pixel d'étendue. */
function corner(id: string) {
  const [z, x, y] = parse(id)
  const k = 2 ** (z - SCOUT)
  return { left: ((x % k) * SIZE) / k, top: ((y % k) * SIZE) / k, k }
}

export function placeOf(extent: Extent, id: string): 'dedans' | 'dehors' | 'bord' {
  if (extent === EVERYWHERE) return 'dedans'
  const { left, top, k } = corner(id)
  const found = new Set<number>()
  for (let v = 0; v < SIZE / k; v++) for (let u = 0; u < SIZE / k; u++) found.add(extent[(top + v) * SIZE + left + u])
  if (found.size > 1 || found.has(1)) return 'bord'
  return found.has(2) ? 'dehors' : 'dedans'
}

/** Rend transparent ce qui est hors de la carte, pour laisser voir celle posée dessous. */
export function cutOut(rgba: Uint8ClampedArray, extent: Extent, id: string) {
  const { left, top, k } = corner(id)
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = i % SIZE
    const at = extent[(top + Math.floor((i - x) / SIZE / k)) * SIZE + left + Math.floor(x / k)]
    if (at === 2 || (at === 1 && pale(rgba, i))) rgba[i * 4 + 3] = 0
  }
}
