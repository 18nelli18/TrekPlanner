import { expect, test } from 'vitest'
import { properName } from './names'

test.each([
  ['refuge du lac blanc', 'Refuge du Lac Blanc'],
  ["l'aiguillette des houches", "L'Aiguillette des Houches"],
  ["abri de berger d'alfred wills", "Abri de Berger d'Alfred Wills"],
  ['les chéserys', 'Les Chéserys'],
  ['agnone', 'Agnone'],
  ["bocca d'oru", "Bocca d'Oru"],
])('%s', (raw, expected) => expect(properName(raw)).toBe(expected))
