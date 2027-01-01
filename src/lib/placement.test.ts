import { describe, expect, it } from 'vitest'
import { arrange, PHOTO, SHIFT, type Rect } from './placement'

const around = (x: number, y: number, half: number): Rect => ({ left: x - half, top: y - half, right: x + half, bottom: y + half })
const side = (solid: Rect[], lines: [number, number][][] = []) => arrange([{ x: 200, y: 200 }], solid, lines)[0]?.side

describe('place des photos', () => {
  it("se met au-dessus de l'endroit, sans couvrir le symbole qui s'y trouve", () => {
    expect(side([])).toBe('haut')
    expect(side([around(200, 200, 13)])).toBe('haut')
  })
  it("change de côté quand un symbole, un repère ou le tracé est déjà là", () => {
    expect(side([around(200, 160, 13)])).toBe('droite')
    expect(side([], [[[0, 160], [400, 160]]])).toBe('bas')
  })
  it("s'efface quand il n'y a de place nulle part", () => {
    expect(side([around(200, 200, 90)])).toBeUndefined()
  })
  it('garde le côté déjà pris, et deux photos ne se chevauchent pas', () => {
    expect(arrange([{ x: 200, y: 200, side: 'gauche' as const }], [], [])[0].side).toBe('gauche')
    const two = arrange([{ x: 200, y: 200 }, { x: 205, y: 200 }], [], [])
    const [a, b] = two.map((p) => [p.photo.x + SHIFT[p.side][0], p.photo.y + SHIFT[p.side][1]])
    expect(Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))).toBeGreaterThanOrEqual(PHOTO)
  })
})
