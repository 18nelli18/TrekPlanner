import { describe, expect, it } from 'vitest'
import type { LngLat } from '../types'
import { distance } from './geo'
import { corridor, PLAN, tilesFor, tileUrl } from './tiles'

/** 20 km vers l'est, un point tous les 40 m comme un vrai tracé. */
const line = Array.from({ length: 500 }, (_, i): LngLat => [6.8 + (i * 40) / 77400, 45.9])
const tileAt = ([lng, lat]: LngLat, z: number) => tilesFor([lng, lat, lng, lat], z)[0].id

describe('cartes à garder', () => {
  const ids = new Set(corridor([line]))
  it('couvre le tracé et 900 m de chaque côté au zoom le plus fin', () => {
    expect(distance(line[0], line.at(-1)!)).toBeGreaterThan(19000)
    for (const [lng, lat] of line)
      for (const dy of [-890, 0, 890]) expect(ids.has(tileAt([lng, lat + dy / 111320], 16))).toBe(true)
  })
  it('garde tous les zooms, sans excès', () => {
    expect(new Set([...ids].map((t) => t.split('/')[0])).size).toBe(11)
    expect(ids.size).toBeGreaterThan(200)
    expect(ids.size).toBeLessThan(900)
  })
  it("ne remplit pas l'espace entre deux lignes éloignées", () => {
    const far = corridor([[[6.8, 45.9]], [[2.35, 48.85]]])
    expect(far).not.toContain(tileAt([4.5, 47.4], 14))
  })
  it('écrit la même adresse que la carte', () => {
    expect(tileUrl(PLAN, '14/8505/5836')).toMatch(/PLANIGNV2.*TILEMATRIX=14&TILEROW=5836&TILECOL=8505$/)
  })
})
