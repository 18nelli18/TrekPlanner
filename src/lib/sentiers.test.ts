import { expect, it } from 'vitest'
import type { LngLat } from '../types'
import { outline, recolour } from '../map/balises'
import { labels, stitch, trailNames } from './sentiers'

it('garde les vrais noms et écarte les numéros de lot', () => {
  expect(trailNames('Pdipr73 3335ot')).toEqual([])
  expect(trailNames('Pdipr73_3433ot_3333ot/Itineraire_autre_3423et/Pdipr 06/Pdipr_38_2023_3232et')).toEqual([])
  expect(trailNames('Pdipr 06/le Tour des Cimes')).toEqual(['Le Tour des Cimes'])
  expect(trailNames('Itinéraires Autres - Pnr du Queyras/Col Lacroix')).toEqual(['Itinéraires Autres - Pnr du Queyras', 'Col Lacroix'])
  expect(trailNames('Circuit des Genêts_13.5km/Circuit des Genêts_13.5km')).toEqual(['Circuit des Genêts 13.5km'])
  expect(trailNames(null)).toEqual([])
})

const [a, b, c, d, e]: LngLat[] = [[0, 0], [1, 0], [2, 0], [3, 0], [2, 1]]

it('raboute les tronçons, même dessinés à l’envers', () => {
  expect(stitch([[c, b], [a, b], [c, d]])).toHaveLength(1)
  expect(stitch([[c, b], [a, b], [c, d]])[0].map(String).sort()).toEqual([a, b, c, d].map(String))
})

it("s'arrête aux croisements et referme les boucles", () => {
  expect(stitch([[a, b], [b, c], [c, d], [c, e]])).toHaveLength(3)
  const loop = stitch([[a, b], [b, e], [e, a]])
  expect(loop).toHaveLength(1)
  expect(loop[0]).toHaveLength(4)
})

it('écrit un nom là où il passe seul, sans le répéter à côté', () => {
  const near: LngLat = [0.001, 0]
  const found = labels([
    { names: ['Tour', 'Boucle'], lines: [[a, near, [0.002, 0]]] },
    { names: ['Tour'], lines: [[[0.002, 0], [0.003, 0], [0.004, 0]], [b, [1.001, 0], [1.002, 0]]] },
    { names: ['Lac Blanc (Depuis la Flégère (Couloir) Via le Bois)'], lines: [[a, b]] },
    { names: [], lines: [[a, b]] },
  ])
  expect(found.filter((l) => l.name === 'Tour').map((l) => l.at)).toEqual([[1.001, 0], [0.003, 0]])
  expect(found.filter((l) => l.name === 'Boucle')).toHaveLength(1)
  expect(found.at(-1)?.name).toBe('Lac Blanc')
})

it('repeint les tronçons sans toucher aux GR', () => {
  const px = new Uint8ClampedArray([0xcc, 0x1f, 0x0c, 255, 0xb2, 3, 3, 255, 0xff, 0xa3, 4, 255, 0xcc, 0x1f, 0x0c, 0])
  recolour(px)
  expect([...px]).toEqual([0x7e, 0x32, 0xc6, 255, 0xb2, 3, 3, 255, 0xff, 0xa3, 4, 255, 0xcc, 0x1f, 0x0c, 0])
})

it('borde les sentiers sans déborder de la tuile', () => {
  const px = new Uint8ClampedArray(3 * 3 * 4)
  px.set([0x7e, 0x32, 0xc6, 255], 3 * 4) // première colonne, deuxième ligne
  outline(px, 3)
  const alpha = [...px].filter((_, i) => i % 4 === 3)
  expect(alpha).toEqual([190, 190, 0, 255, 190, 0, 190, 190, 0])
})
