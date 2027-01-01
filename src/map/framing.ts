import type { Map as GlMap, PaddingOptions } from 'maplibre-gl'
import type { LngLat } from '../types'
import { useStore } from '../store'
import { distance } from '../lib/geo'

/** Marges à laisser autour d'un tracé pour qu'aucune commande ne le recouvre. */
export function framing(map: GlMap, b: [LngLat, LngLat]): PaddingOptions {
  const el = map.getContainer()
  if (el.clientWidth >= 600) return { top: 100, bottom: 50, left: 60, right: 170 }
  // Sur téléphone, la vignette du profil occupe le coin : on l'évite par le côté où le tracé a de la place.
  const mini = !useStore.getState().listing && !el.closest('.scene')?.querySelector('.profile')
  const tall = distance(b[0], [b[0][0], b[1][1]]) > distance(b[0], [b[1][0], b[0][1]])
  return { top: 92, bottom: mini && !tall ? 112 : 40, left: mini && tall ? 112 : 30, right: 48 }
}
