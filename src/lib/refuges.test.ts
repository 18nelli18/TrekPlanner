import { expect, test } from 'vitest'
import { readPhotos } from './refuges'

const comment = (id: number, text: string, photo = true) => ({
  id_commentaire: id, date_commentaire: '2025-08-17 17:45:58.89+02', texte_commentaire: text, auteur_commentaire: 'MarcT',
  ...(photo && { 'photo-reduite': `/photos_points/${id}-reduite.jpeg`, 'photo-originale': `/photos_points/${id}-originale.jpeg` }),
})

test('ne garde que les commentaires illustrés, avec leur crédit', () => {
  const res = { 0: comment(3, 'Vue intérieure'), 1: comment(2, 'Sans photo', false), 2: comment(1, 'Long avis. '.repeat(20)), copyright: 'CC By-Sa 2.0' }
  const photos = readPhotos(res, 'Abri', 'https://www.refuges.info/point/9/')
  expect(photos.map((p) => p.title)).toEqual(['Vue intérieure', 'Abri'])
  expect(photos[0]).toMatchObject({
    small: 'https://www.refuges.info/photos_points/3-reduite.jpeg',
    link: 'https://www.refuges.info/point/9/#C3',
    credit: 'MarcT, août 2025, CC BY-SA 2.0, refuges.info',
  })
  expect(readPhotos({ copyright: 'x' }, 'Abri', '')).toEqual([])
})
