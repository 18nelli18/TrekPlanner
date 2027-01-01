import { expect, test } from 'vitest'
import { beside, type Box } from './beside'

const card = { width: 300, height: 160 }
const overlaps = (a: Box, s: { left: number; top: number }) =>
  s.left < a.left + a.width && s.left + card.width > a.left && s.top < a.top + a.height && s.top + card.height > a.top

test('à droite quand il y a la place', () => {
  expect(beside({ left: 20, top: 80, width: 150, height: 40 }, card, { width: 1400, height: 900 })).toEqual({ left: 184, top: 80 })
})

test('à gauche de la carte, sur la feuille de route', () => {
  const map = { left: 384, top: 0, width: 1016, height: 700 }
  const s = beside(map, card, { width: 1400, height: 900 })
  expect(overlaps(map, s)).toBe(false)
})

test('sur téléphone, sous la carte ou au-dessus des fiches', () => {
  const phone = { width: 375, height: 812 }
  const map = { left: 0, top: 0, width: 375, height: 406 }
  const sheet = { left: 16, top: 460, width: 343, height: 340 }
  expect(overlaps(map, beside(map, card, phone))).toBe(false)
  expect(overlaps(sheet, beside(sheet, card, phone))).toBe(false)
})

test("reste dans l'écran même sans place, et au milieu sans cible", () => {
  const s = beside({ left: 0, top: 0, width: 320, height: 480 }, card, { width: 320, height: 480 })
  expect(s.left).toBeGreaterThanOrEqual(0)
  expect(s.top + card.height).toBeLessThanOrEqual(480)
  expect(beside(null, card, { width: 1300, height: 760 })).toEqual({ left: 500, top: 300 })
})
