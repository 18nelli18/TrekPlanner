import { useEffect, useRef, type RefObject } from 'react'
import { Marker, type GeoJSONSource, type Map as GlMap } from 'maplibre-gl'
import type { LngLat } from '../types'
import { useStore, type OverlayId } from '../store'
import { loadRefuges, type Refuge } from '../lib/refuges'
import { loadStations, loadStops, type Stop } from '../lib/stops'
import { photosIn, type Photo } from '../lib/commons'
import { zonesIn, type Zone } from '../lib/bivouac'
import { labels, trailsIn, type Trail } from '../lib/sentiers'
import type { Itinerary } from '../lib/itinerary'
import { printedIn } from './violet'
import { arrange, SHIFT, type Rect, type Side } from '../lib/placement'
import type { Bbox } from '../lib/tiles'

const RANK: Record<string, number> = { garde: 0, gite: 1, cabane: 1, danger: 2, eau: 3 }
const MIN_ZOOM: Partial<Record<OverlayId, number>> = { refuges: 8, gares: 6, photos: 11.5, bivouac: 8, balises: 10 }
const FAR: Partial<Record<OverlayId, string>> = { balises: 'GR et tours seulement : zoomez pour les sentiers locaux' }
/** Dans « Mes randos », ces points couvriraient les tracés : ils attendent qu'une rando soit ouverte. */
const POINTS: OverlayId[] = ['refuges', 'photos']
/** De plus loin, et dans « Mes randos », on ne montre que les gares de train. */
const STOPS_FROM = 9
/** Lire le violet de la TOP 25 demande beaucoup de tuiles : on attend d'être assez près. */
const PRINTED_FROM = 12.5
/** Les simples arrêts de bus et les points d'eau n'apparaissent qu'à partir de ce zoom. */
const MINOR_FROM = 12
const onScreen = (n: number, noun: [string, string]) => (n ? `${n} ${noun[n > 1 ? 1 : 0]} à l'écran` : 'Rien dans la zone affichée')
const PHOTOS: [string, string] = ['photo', 'photos']
/** Demi-côté d'un symbole de gare ou de refuge, en pixels. */
const SYMBOL = 13

export const point = (at: LngLat, properties: object) => ({
  type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: at }, properties: properties as GeoJSON.GeoJsonProperties,
})
export const collection = (features: object[]) => ({ type: 'FeatureCollection', features }) as GeoJSON.FeatureCollection

/** Zone à charger : l'écran. En relief il va jusqu'à l'horizon, on s'en tient alors aux alentours du centre. */
function loadingBox(map: GlMap): Bbox {
  const b = map.getBounds()
  const { lng, lat } = map.getCenter()
  const { clientWidth, clientHeight } = map.getContainer()
  const degrees = (0.7 * Math.max(clientWidth, clientHeight) * 360) / (512 * 2 ** map.getZoom())
  const [dx, dy] = [degrees, degrees * Math.cos((lat * Math.PI) / 180)]
  return [Math.max(b.getWest(), lng - dx), Math.max(b.getSouth(), lat - dy), Math.min(b.getEast(), lng + dx), Math.min(b.getNorth(), lat + dy)]
}

/** Charge les données des calques visibles à chaque déplacement de la carte. */
export function useOverlays(mapRef: RefObject<GlMap | null>, ready: boolean, itinerary: Itinerary) {
  const layers = useStore((s) => s.layers)
  // Sans aucun tracé à laisser voir, le menu montre les mêmes points que le reste de l'application.
  const listing = useStore((s) => s.listing && s.trips.some((t) => t.waypoints.length))
  const flight = useStore((s) => s.flight)
  const setStatus = useStore((s) => s.setStatus)
  const photoMarkers = useRef(new Map<string, { marker: Marker; side: Side }>())
  const photosShown = useRef<Photo[]>([])
  const photosFound = useRef<Photo[]>([])
  /** Symboles dessinés, que les photos doivent laisser voir. */
  const symbols = useRef<Record<string, LngLat[]>>({})
  const days = useRef(itinerary.days)
  days.current = itinerary.days
  const place = useRef<() => number>(() => 0)

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    let turn = 0
    let timer: ReturnType<typeof setTimeout>

    /** Ne touche qu'aux vignettes qui changent : celles qui restent ne clignotent pas. */
    const drawPhotos = (placed: { photo: Photo; side: Side }[]) => {
      const shown = placed.map((p) => p.photo)
      const markers = photoMarkers.current
      photosShown.current = shown
      const ids = new Set(shown.map((p) => p.id))
      for (const [id, { marker }] of markers)
        if (!ids.has(id)) {
          marker.remove()
          markers.delete(id)
        }
      for (const { photo: p, side } of placed) {
        const old = markers.get(p.id)
        if (old) {
          if (old.side !== side) {
            old.side = side
            old.marker.getElement().dataset.side = side
            old.marker.setOffset(SHIFT[side])
          }
          continue
        }
        const el = document.createElement('button')
        el.className = 'vignette'
        el.dataset.side = side
        el.setAttribute('aria-label', `Photo : ${p.title}`)
        const img = document.createElement('img')
        img.alt = ''
        img.onerror = () => {
          if (p.original && img.src !== p.original) img.src = p.original
        }
        img.src = p.thumb
        el.append(img)
        el.addEventListener('click', (e) => {
          e.stopPropagation()
          const items = photosShown.current
          useStore.getState().set({ viewer: { items, index: items.findIndex((i) => i.id === p.id) } })
        })
        markers.set(p.id, { side, marker: new Marker({ element: el, offset: SHIFT[side] }).setLngLat([p.lng, p.lat]).addTo(map) })
      }
    }

    /** Pose les photos là où elles ne cachent rien. À refaire quand la carte, les symboles ou le tracé changent. */
    place.current = () => {
      // Ni photo à placer, ni place à chercher quand la carte défile en 3D.
      if (!photosFound.current.length || useStore.getState().flight) {
        drawPhotos([])
        return 0
      }
      const frame = map.getContainer().getBoundingClientRect()
      const near = ({ x, y }: { x: number; y: number }) => x > -90 && y > -90 && x < frame.width + 90 && y < frame.height + 90
      const solid: Rect[] = Object.values(symbols.current).flat().map((at) => map.project(at)).filter(near)
        .map(({ x, y }) => ({ left: x - SYMBOL, top: y - SYMBOL, right: x + SYMBOL, bottom: y + SYMBOL }))
      for (const el of map.getContainer().querySelectorAll('.repere')) {
        const r = el.getBoundingClientRect()
        if (r.width) solid.push({ left: r.left - frame.left, top: r.top - frame.top, right: r.right - frame.left, bottom: r.bottom - frame.top })
      }
      const lines = days.current.map((d) =>
        d.coords.map((c) => map.project(c)).filter((p, i, all) => near(p) || (all[i + 1] && near(all[i + 1]))).map((p): [number, number] => [p.x, p.y]),
      )
      const before = photoMarkers.current
      const photos = photosFound.current
        .map((p) => ({ p, ...map.project([p.lng, p.lat]), side: before.get(p.id)?.side }))
        .filter(near)
        // Celles déjà affichées passent d'abord : elles restent en place.
        .sort((a, b) => Number(!a.side) - Number(!b.side))
      const placed = arrange(photos, solid, lines).map(({ photo, side }) => ({ photo: photo.p, side }))
      // Le compte affiché suit, si le chargement était fini.
      const settled = useStore.getState().layerStatus.photos === onScreen(photosShown.current.length, PHOTOS)
      drawPhotos(placed)
      if (settled) setStatus('photos', onScreen(placed.length, PHOTOS))
      return placed.length
    }

    async function refresh<T>(id: OverlayId, noun: [string, string], load: (onPart: (items: T[]) => void) => Promise<T[]>, draw: (items: T[]) => number, note?: string | ((n: number) => string | undefined)) {
      const mine = turn
      if (!layers.on[id]) return
      // Sans les trains, le calque des gares n'a rien à montrer de loin.
      const noTrain = id === 'gares' && !layers.stopKinds.train
      if (listing && (noTrain || POINTS.includes(id))) {
        setStatus(id, "S'affiche en ouvrant une rando")
        draw([])
        return
      }
      if (map!.getZoom() < (noTrain ? STOPS_FROM : MIN_ZOOM[id]!)) {
        setStatus(id, FAR[id] ?? 'Zoomez pour les afficher')
        draw([])
        return
      }
      setStatus(id, 'Chargement…')
      let partial = 0
      try {
        const items = await load((part) => {
          if (mine !== turn) return
          partial = draw(part)
          if (partial) setStatus(id, `${partial} ${noun[partial > 1 ? 1 : 0]}, la suite arrive…`)
        })
        if (mine !== turn) return
        const n = draw(items)
        setStatus(id, (typeof note === 'function' ? note(n) : n && note) || onScreen(n, noun))
      } catch {
        if (mine === turn) setStatus(id, partial ? `${partial} ${noun[partial > 1 ? 1 : 0]}, le reste n'a pas répondu` : 'Service injoignable, déplacez la carte pour réessayer')
      }
    }

    const run = () => {
      turn++
      const box = loadingBox(map)
      const inside = (p: { lng: number; lat: number }) => p.lng >= box[0] && p.lng <= box[2] && p.lat >= box[1] && p.lat <= box[3]
      const draw = (id: string, features: object[]) => (map.getSource(id) as GeoJSONSource).setData(collection(features))

      /** Retient où sont ces symboles, et écarte les photos qui les couvraient. */
      const note = (id: string, list: { lng: number; lat: number }[]) => {
        symbols.current[id] = list.map((s) => [s.lng, s.lat])
        place.current()
      }
      for (const id of ['refuges', 'gares'] as const) if (!layers.on[id]) symbols.current[id] = []

      void refresh<Refuge>('refuges', ['point', 'points'], () => loadRefuges(box), (items) => {
        const list = items.filter((r) => layers.refugeKinds[r.kind] && (r.kind !== 'eau' || map.getZoom() >= MINOR_FROM))
        draw('refuges', list.map((r) => point([r.lng, r.lat], {
          id: r.id, name: r.name, icon: r.closed ? `${r.kind}-ferme` : r.kind, abri: r.kind !== 'eau', rang: RANK[r.kind] + (r.closed ? 5 : 0),
        })))
        note('refuges', list)
        return list.filter(inside).length
      })

      const trainsOnly = listing || map.getZoom() < STOPS_FROM
      void refresh<Stop>('gares', trainsOnly ? ['gare', 'gares'] : ['arrêt', 'arrêts'], (onPart) => (trainsOnly ? loadStations : loadStops)(box, onPart), (items) => {
        const list = items.filter((s) => layers.stopKinds[s.kind] && (s.major || map.getZoom() >= MINOR_FROM))
        draw('gares', list.map((s) => point([s.lng, s.lat], { id: s.id, name: s.name, icon: s.kind, major: s.major, rang: s.rank ?? 0 })))
        note('gares', list)
        return list.filter(inside).length
      }, trainsOnly ? `Gares de train seulement, ${listing ? 'le reste en ouvrant une rando' : 'zoomez pour les autres arrêts'}` : undefined)

      void refresh<Zone>('bivouac', ['zone réglementée', 'zones réglementées'], () => zonesIn(box, map.getZoom()), (zones) => {
        draw('bivouac', zones.map((z) => ({ type: 'Feature', geometry: z.geometry, properties: { status: z.status } })))
        return zones.length
      })

      let nameless = false
      void refresh<Trail>('balises', ['sentier nommé', 'sentiers nommés'], async (onPart) => {
        // Les sentiers sans nom s'ajoutent aux autres ; s'ils ne viennent pas, les autres suffisent.
        const parts: Trail[][] = [[], []]
        const part = (k: number) => (trails: Trail[]) => {
          parts[k] = trails
          onPart(parts.flat())
        }
        const [named] = await Promise.allSettled([trailsIn(box, part(0)), map.getZoom() >= PRINTED_FROM ? printedIn(box, part(1)) : []])
        if (named.status === 'rejected') throw named.reason
        return parts.flat()
      }, (trails) => {
        // Les noms sont entourés de retours à la ligne : on en cherche un sans tomber sur un autre qui le contient.
        draw('sentiers', [
          ...trails.map((t) => ({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: t.lines }, properties: { noms: `\n${t.names.join('\n')}\n` } })),
          ...labels(trails).map((l) => point(l.at, { nom: l.name })),
        ])
        const seen = trails.filter((t) => t.lines.some((l) => l.some(([lng, lat]) => inside({ lng, lat }))))
        nameless = seen.length > 0
        return new Set(seen.flatMap((t) => t.names)).size
      }, (n) => (!n && nameless ? "Sentiers sans nom à l'écran" : undefined))

      if (!layers.on.photos) photosFound.current = []
      place.current()
      void refresh<Photo>('photos', PHOTOS, (onPart) => photosIn(box, map.getZoom(), onPart), (items) => {
        photosFound.current = items
        return place.current()
      })
    }

    let waiting = false
    const later = () => {
      // Pendant le survol en 3D, la carte bouge sans arrêt : on recharge de temps en temps, sans attendre qu'elle se pose.
      const flying = useStore.getState().flight
      if (flying && waiting) return
      clearTimeout(timer)
      waiting = true
      timer = setTimeout(() => {
        waiting = false
        run()
      }, flying ? 2500 : 250)
    }
    run()
    map.on('moveend', later)
    return () => {
      turn++
      clearTimeout(timer)
      map.off('moveend', later)
    }
  }, [mapRef, ready, layers, listing, setStatus])

  /* Un point ou un bout de tracé de plus : les photos lui laissent la place. Elles s'effacent pendant le survol en 3D. */
  useEffect(() => {
    // Les repères du tracé se posent dans le même temps : on les attend pour les mesurer.
    const frame = requestAnimationFrame(() => place.current())
    return () => cancelAnimationFrame(frame)
  }, [itinerary, flight])

  /* Les vignettes disparaissent avec la carte qui les porte. */
  useEffect(() => {
    const markers = photoMarkers.current
    return () => {
      markers.forEach(({ marker }) => marker.remove())
      markers.clear()
    }
  }, [mapRef, ready])
}
