import type { LngLat } from '../types'
import { distance } from './geo'

/* Liens Google Maps : aucun compte ni clé. */

/**
 * La carte Google autour du point, avec en bleu tout ce qui a une vue Street View.
 * Le lien officiel (map_action=pano) ouvre un écran noir dès que la vue est à plus de 50 m, le cas courant en montagne.
 */
export const streetViewUrl = ([lng, lat]: LngLat) => {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`
  return `https://www.google.com/maps/place/${at}/@${at},16z/data=!5m1!1e5`
}

/** Le lecteur Street View que Google laisse intégrer dans une page, sans clé. Il cherche une vue à 50 m au plus. */
export const streetEmbedUrl = ([lng, lat]: LngLat) =>
  `https://www.google.com/maps?layer=c&cbll=${lat.toFixed(6)},${lng.toFixed(6)}&cbp=11,0,0,0,0&hl=fr&output=svembed`

export const googlePlaceUrl = (at: LngLat, name?: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name ? `${name} ${at[1].toFixed(4)},${at[0].toFixed(4)}` : `${at[1].toFixed(6)},${at[0].toFixed(6)}`)}`

export const transitUrl = ([lng, lat]: LngLat, from?: LngLat) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=transit` +
  (from ? `&origin=${from[1].toFixed(6)},${from[0].toFixed(6)}` : '')

/* Avec une clé Maps JavaScript, le panorama s'ouvre dans l'appli. Seul ce qui sert est typé. */
interface Panorama {
  setPano(id: string): void
}
interface StreetViewLibrary {
  StreetViewPanorama: new (el: HTMLElement, options: object) => Panorama
  StreetViewService: new () => {
    getPanorama(q: object): Promise<{ data: { location: { pano: string; latLng: { lat(): number; lng(): number } } } }>
  }
}
interface GoogleMaps {
  importLibrary(name: 'streetView'): Promise<StreetViewLibrary>
}
type GoogleWindow = Window & { google?: { maps?: GoogleMaps }; __gmapsReady?: () => void; gm_authFailure?: () => void }

let loading: Promise<GoogleMaps> | null = null

function loadMaps(key: string): Promise<GoogleMaps> {
  loading ??= new Promise<GoogleMaps>((resolve, reject) => {
    const w = window as GoogleWindow
    const fail = (message: string) => {
      loading = null
      reject(new Error(message))
    }
    w.__gmapsReady = () => resolve(w.google!.maps!)
    w.gm_authFailure = () => window.dispatchEvent(new Event('google-auth-failure'))
    const s = document.createElement('script')
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=quarterly&loading=async&language=fr&callback=__gmapsReady`
    s.onerror = () => fail('Google Maps est injoignable.')
    document.head.append(s)
  })
  return loading
}

/** Ouvre la vue la plus proche dans `el` et rend sa distance au point, en mètres. */
export async function openPanorama(el: HTMLElement, at: LngLat, key: string): Promise<number> {
  const lib = await (await loadMaps(key)).importLibrary('streetView')
  const found = await new lib.StreetViewService().getPanorama({ location: { lat: at[1], lng: at[0] }, radius: 500 }).catch(() => null)
  if (!found) throw new Error('Pas de vue Street View à moins de 500 m.')
  const { pano, latLng } = found.data.location
  new lib.StreetViewPanorama(el, { pano, addressControl: false, fullscreenControl: false })
  return distance(at, [latLng.lng(), latLng.lat()])
}
