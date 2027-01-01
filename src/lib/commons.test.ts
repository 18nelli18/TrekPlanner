import { describe, expect, it } from 'vitest'
import { fileUrl } from './commons'
import { md5 } from './md5'

describe('md5', () => {
  it('donne les empreintes de référence', () => {
    expect(md5('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6')
    expect(md5('1234567890'.repeat(8))).toBe('57edf4a22be3c955ac49da2e2107b67a')
  })
})

describe('adresse des images Commons', () => {
  it("retrouve le dossier d'un fichier", () => {
    expect(fileUrl('Example.jpg')).toBe('https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg')
    expect(fileUrl('Example.jpg', 250)).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/Example.jpg/250px-Example.jpg')
  })
  it('traite espaces et accents', () => {
    const url = fileUrl('Refuge de Chabournéou.JPG', 250)
    expect(url).toMatch(/\/thumb\/4\/48\/Refuge_de_Chabourn%C3%A9ou\.JPG\/250px-Refuge_de_Chabourn%C3%A9ou\.JPG$/)
  })
})
