import { describe, expect, it } from 'vitest'
import { cutOut, extentOf, glance, MARGIN, NOWHERE, placeOf, scoutOf, SIZE, WIDE } from './coverage'

type Ink = [number, number, number]
const MAP: Ink = [150, 120, 90]
const NONE: Ink = [255, 255, 255]
const HAZE: Ink = [226, 224, 220]
/** Image carrée ; les coordonnées partent du coin de la tuile, marge en négatif. */
const picture = (size: number, ink: (x: number, y: number) => Ink) => {
  const m = (size - SIZE) / 2
  const rgba = new Uint8ClampedArray(size * size * 4).fill(255)
  for (let i = 0; i < size * size; i++) rgba.set(ink((i % size) - m, Math.floor(i / size) - m), i * 4)
  return rgba
}
const alpha = (rgba: Uint8ClampedArray, x: number, y: number) => rgba[(y * SIZE + x) * 4 + 3]

describe('étendue de la TOP 25', () => {
  // Carte à gauche, rien à partir de la colonne 130.
  const border = extentOf(picture(WIDE, (x) => (x >= 130 ? NONE : MAP)))

  it('retrouve la tuile où regarder', () => {
    expect(scoutOf('13/4255/2918')).toBe('10/531/364')
    expect(scoutOf('10/531/364')).toBe('10/531/364')
  })
  it('ne regarde de près que les tuiles du bord', () => {
    expect(glance(picture(SIZE, () => NONE))).toBe('dehors')
    expect(glance(picture(SIZE, (x) => (x >= 130 ? NONE : MAP)))).toBe('bord')
    expect(glance(picture(SIZE, (x, y) => (x % 20 < 12 && y % 20 < 12 ? NONE : MAP)))).toBe('dedans')
  })
  it('sépare dedans, dehors et le bord', () => {
    // Au zoom 12, une tuile couvre 64 pixels de l'étendue.
    expect(placeOf(border, '12/0/0')).toBe('dedans')
    expect(placeOf(border, '12/1/3')).toBe('dedans')
    expect(placeOf(border, '12/2/0')).toBe('bord')
    expect(placeOf(border, '12/3/3')).toBe('dehors')
    expect(placeOf(border, '16/33/5')).toBe('dehors')
    expect(placeOf(NOWHERE, '14/5/5')).toBe('dehors')
  })
  it('ne prend pas un champ blanc pour un bord de carte', () => {
    const field = extentOf(picture(WIDE, (x, y) => (x > 40 && x < 70 && y > 40 && y < 70 ? NONE : MAP)))
    expect(field.every((v) => v === 0)).toBe(true)
  })
  it("retire l'ombrage qui déborde, sans entamer la carte", () => {
    const row = extentOf(picture(WIDE, (x) => (x >= 130 ? NONE : x >= 127 || x === 50 ? HAZE : MAP))).subarray(0, SIZE)
    expect(row.indexOf(1)).toBe(126)
    expect(row.indexOf(2)).toBe(128)
  })
  it('retire aussi celui dont le blanc est sur la tuile voisine', () => {
    const top = extentOf(picture(WIDE, (_, y) => (y < -2 ? NONE : y < 4 ? HAZE : MAP)))
    expect([0, 2, 3, 4, 5].map((y) => top[y * SIZE + 9])).toEqual([2, 2, 1, 1, 0])
    expect(MARGIN).toBeGreaterThan(8)
  })
  it('ne découpe que le hors-carte', () => {
    // Tuile 12/2/0 : le bord tombe 2 pixels d'étendue après son côté gauche, soit 8 pixels.
    const tile = picture(SIZE, (x, y) => (x >= 8 || (x === 1 && y === 1) ? NONE : MAP))
    cutOut(tile, border, '12/2/0')
    expect(alpha(tile, 1, 1)).toBe(255)
    expect(alpha(tile, 7, 100)).toBe(255)
    expect(alpha(tile, 8, 100)).toBe(0)
    expect(alpha(tile, 200, 100)).toBe(0)
  })
})
