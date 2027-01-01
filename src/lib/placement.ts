export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}
export type Side = 'haut' | 'droite' | 'gauche' | 'bas'

/** Côté d'une vignette, et distance entre son bord et l'endroit qu'elle montre : de quoi laisser voir un symbole. */
export const PHOTO = 58
export const STEM = 17
const AIR = 4
/** Maille du quadrillage où l'on note le passage du tracé. */
const CELL = 10
const REACH = PHOTO / 2 + STEM

export const SHIFT: Record<Side, [number, number]> = { haut: [0, -REACH], droite: [REACH, 0], gauche: [-REACH, 0], bas: [0, REACH] }
const SIDES = Object.keys(SHIFT) as Side[]

const touch = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/** Cases traversées par le tracé, sans trou entre deux points éloignés. */
function cells(lines: [number, number][][]): Set<string> {
  const out = new Set<string>()
  for (const line of lines)
    for (let i = 0; i < line.length; i++) {
      const [x, y] = line[i]
      const [px, py] = line[Math.max(0, i - 1)]
      const steps = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / CELL))
      for (let k = 1; k <= steps; k++) out.add(`${Math.floor((px + ((x - px) * k) / steps) / CELL)},${Math.floor((py + ((y - py) * k) / steps) / CELL)}`)
    }
  return out
}

/**
 * Cherche pour chaque photo un côté où elle ne couvre rien : ni symbole, ni repère, ni tracé, ni autre photo.
 * Au-dessus de préférence ; `side` est le côté qu'elle occupe déjà, à garder si possible. Sans place, elle attend un zoom.
 */
export function arrange<T extends { x: number; y: number; side?: Side }>(photos: T[], solid: Rect[], lines: [number, number][][]): { photo: T; side: Side }[] {
  const path = cells(lines)
  const taken = [...solid]
  const crossed = (r: Rect) => {
    for (let x = Math.floor(r.left / CELL); x <= Math.floor(r.right / CELL); x++)
      for (let y = Math.floor(r.top / CELL); y <= Math.floor(r.bottom / CELL); y++) if (path.has(`${x},${y}`)) return true
    return false
  }
  return photos.flatMap((photo) => {
    for (const side of photo.side ? [photo.side, ...SIDES.filter((s) => s !== photo.side)] : SIDES) {
      const [cx, cy] = [photo.x + SHIFT[side][0], photo.y + SHIFT[side][1]]
      const half = PHOTO / 2 + AIR
      const box = { left: cx - half, top: cy - half, right: cx + half, bottom: cy + half }
      if (taken.some((t) => touch(t, box)) || crossed(box)) continue
      taken.push(box)
      return [{ photo, side }]
    }
    return []
  })
}
