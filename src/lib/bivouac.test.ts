import { describe, expect, it } from 'vitest'
import { sum, tidy } from './bivouac'
import { RULES, STATUSES } from './bivouac-regles'

const zone = (kind: 'parc' | 'nationale' | 'site', id: string, name = 'Zone') => ({ kind, id, name })
const chamonix = { nom: 'Chamonix-Mont-Blanc', codeDepartement: '74' }

describe('règle du bivouac en un point', () => {
  it('donne la règle propre à la zone', () => {
    const [a] = sum([zone('parc', 'FR3300010', 'Calanques')], { nom: 'Marseille', codeDepartement: '13' })
    expect(a).toMatchObject({ status: 'interdit', place: 'Calanques, cœur de parc national' })
  })
  it('met la règle la plus stricte en tête', () => {
    const list = sum([zone('parc', 'FR3300005'), zone('nationale', 'FR3600018')], chamonix)
    expect(list.map((a) => a.status)).toEqual(['lieux', 'conditions'])
  })
  it('préfère la règle du parc à celle, générale, du site classé', () => {
    expect(sum([zone('site', 'FR3201257'), zone('parc', 'FR3300001')], chamonix).map((a) => a.status)).toEqual(['lieux'])
    expect(sum([zone('site', 'FR3201257')], chamonix)[0].status).toBe('verifier')
  })
  it("n'annonce jamais une permission sans règle connue", () => {
    expect(sum([zone('nationale', 'FR3699999')], chamonix)[0].status).toBe('verifier')
    expect(sum([zone('parc', 'FR3500001', 'Lauvitel')], chamonix)[0]).toMatchObject({ status: 'verifier', place: 'Lauvitel, réserve intégrale' })
  })
  it('distingue zone libre, Corse et étranger', () => {
    expect(sum([], chamonix)[0]).toMatchObject({ status: 'libre', place: 'Chamonix-Mont-Blanc' })
    expect(sum([], { nom: 'Corte', codeDepartement: '2B' })[0].status).toBe('verifier')
    expect(sum([], { nom: 'Dijon', codeDepartement: '21' })[0].status).toBe('libre')
    expect(sum([])[0].status).toBe('etranger')
  })
})

it('chaque règle a un texte, un lien et un statut connus', () => {
  for (const [id, r] of Object.entries(RULES)) {
    expect(id).toMatch(/^FR3[36]00\d{3}$/)
    expect(r.link).toMatch(/^https:\/\//)
    expect(r.text.length).toBeGreaterThan(15)
    expect(STATUSES).toContain(r.status)
  }
})

it('remet les noms en forme', () => {
  expect(tidy("Gorges De L'Ardèche")).toBe("Gorges de l'Ardèche")
  expect(tidy('FRANKENTHAL-MISSHEIMLE')).toBe('Frankenthal-Missheimle')
  expect(tidy('Prats-De-Mollo-La-Preste')).toBe('Prats-de-Mollo-la-Preste')
})
