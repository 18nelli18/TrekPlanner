import type { LngLat } from '../types'
import type { Photo } from './commons'
import { distance } from './geo'
import { fetchJson } from './net'

interface PanoramaxItem {
  id: string
  geometry: { coordinates: LngLat }
  properties: { datetime: string; license?: string; 'geovisio:producer'?: string }
  assets: { thumb?: { href: string }; sd: { href: string } }
}

/** Vues de rue libres Panoramax (IGN et OpenStreetMap France). */
export async function streetNear(at: LngLat): Promise<Photo[]> {
  const res = await fetchJson<{ features: PanoramaxItem[] }>(
    `https://api.panoramax.xyz/api/search?place_position=${at.join(',')}&place_distance=0-120&limit=6`,
  )
  return res.features
    .map((f) => {
      const p = f.properties
      const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(p.datetime))
      return {
        id: `p${f.id}`, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
        thumb: f.assets.thumb?.href ?? f.assets.sd.href, title: `Vue de rue, ${month}`,
        credit: [p['geovisio:producer'], p.license, 'Panoramax'].filter(Boolean).join(', '),
        link: `https://api.panoramax.xyz/?focus=pic&pic=${f.id}`,
        frame: `https://api.panoramax.xyz/?focus=pic&pic=${f.id}`,
        distance: distance(at, f.geometry.coordinates),
      }
    })
    .sort((a, b) => a.distance - b.distance)
}
