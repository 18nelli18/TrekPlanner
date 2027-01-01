import { useEffect, useRef, useState } from 'react'
import {
  AttributionControl, Map as GlMap, Marker, NavigationControl, Popup, ScaleControl, setWorkerUrl,
  type GeoJSONSource, type MapMouseEvent,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { LegMode, LngLat } from '../types'
import { useStore } from '../store'
import { useTheme } from '../theme'
import { useItinerary } from '../useItinerary'
import { bounds, distance, nearestOnLine } from '../lib/geo'
import { displayPosition, legViews, type Itinerary } from '../lib/itinerary'
import { label } from '../lib/names'
import { framing } from './framing'
import { Relief } from './relief'
import { along, shade, spotlight, styleFor } from './style'
import { GLYPHS, rasterize, symbolSvg } from './symbols'
import { useFlightCamera } from './useFlight'
import { collection, point, useOverlays } from './useOverlays'
import { useOtherTrips } from './useOtherTrips'
import { useOnline } from '../ui/useOnline'

setWorkerUrl(workerUrl)

const VIEW = 'trace.view'
const TRASH =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13M8 5.500V3.500h4v2M5 5.500l.8 11h8.400l.8-11M8.300 8.500v5M11.700 8.500v5" /></svg>'
const PERSON =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="4.4" r="3"/><path d="M6.8 8.4h6.4c.8 0 1.4.6 1.4 1.4v3.7h-1.5l-.5 5H7.4l-.5-5H5.4V9.8c0-.8.6-1.4 1.4-1.4z"/></svg>'
/** Bord droit de la fiche posée sur la carte, en pixels. */
const CARD_EDGE = 350

function savedView(): { center: LngLat; zoom: number } {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW) ?? '')
    if (Number.isFinite(v.zoom)) return v
  } catch {
    /* première visite */
  }
  return { center: [6.63, 45.55], zoom: 8.3 }
}

interface OnRoute {
  day: number
  i: number
  /** Index du point d'arrivée du tronçon touché. */
  leg: number
  point: LngLat
  distance: number
}

function locate(it: Itinerary, at: LngLat): OnRoute | null {
  let best: OnRoute | null = null
  for (const day of it.days) {
    const n = nearestOnLine(at, day.coords)
    if (!n || (best && n.distance >= best.distance)) continue
    const i = n.t > 0.5 ? n.index + 1 : n.index
    const stop = day.stops.find((s, k) => k > 0 && s.d >= day.d[i] - 0.01) ?? day.stops[day.stops.length - 1]
    best = { day: day.index, i, leg: stop.index, point: n.point, distance: n.distance }
  }
  return best
}

export function MapView() {
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<GlMap | null>(null)
  const relief = useRef<Relief | null>(null)
  const [ready, setReady] = useState(false)
  const itinerary = useItinerary()
  const itRef = useRef(itinerary)
  const markers = useRef(new Map<string, { marker: Marker; signature: string }>())
  itRef.current = itinerary

  const trip = useStore((s) => s.trip)
  const legs = useStore((s) => s.legs)
  const layers = useStore((s) => s.layers)
  const activeDay = useStore((s) => s.activeDay)
  const hover = useStore((s) => s.hover)
  const pick = useStore((s) => s.pick)
  const street = useStore((s) => s.street)
  const focus = useStore((s) => s.focus)
  const listing = useStore((s) => s.listing)
  const glance = useStore((s) => s.glance)
  const beacon = useStore((s) => s.beacon)
  const flight = useStore((s) => s.flight)
  const others = useOtherTrips()
  /** Nom de la rando survolée dans le menu. */
  const plate = useRef<Marker>(null)
  const dark = useTheme((s) => s.dark)
  const online = useOnline()

  /* Création de la carte et gestes */
  useEffect(() => {
    const map = new GlMap({
      container: host.current!, style: styleFor(useTheme.getState().dark), ...savedView(), minZoom: 5, maxZoom: 17.9, maxPitch: 0,
      dragRotate: false, attributionControl: false,
      locale: { 'NavigationControl.ZoomIn': 'Zoomer', 'NavigationControl.ZoomOut': 'Dézoomer' },
    })
    mapRef.current = map
    if (import.meta.env.DEV) (window as unknown as { carte: GlMap }).carte = map
    const narrow = host.current!.clientWidth < 700
    map.addControl(new AttributionControl({ compact: narrow }), 'bottom-right')
    // MapLibre déplie les crédits au départ ; sur petit écran ils cacheraient la carte.
    if (narrow) map.once('load', () => host.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    map.addControl(new ScaleControl({ maxWidth: 110 }), 'bottom-left')
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right')
    relief.current = new Relief()
    map.addControl(relief.current, 'bottom-right')

    const st = useStore.getState
    const tip = new Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'tip' })
    let press: { at: { x: number; y: number }; leg: number; moved: boolean } | null = null

    const symbolAt = (e: MapMouseEvent) => {
      const { x, y } = e.point
      const near = map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ['trains', 'refuges', 'gares'] })
      // Symboles superposés : on préfère un refuge ou une gare à une source ou un arrêt de bus.
      const f = near.find((n) => n.properties.major || n.properties.abri) ?? near[0]
      return f && {
        kind: f.layer.id, id: f.properties.id as string, name: f.properties.name as string,
        at: (f.geometry as GeoJSON.Point).coordinates as LngLat,
      }
    }
    const routeAt = (e: MapMouseEvent) =>
      map.queryRenderedFeatures(e.point, { layers: ['trace-prise'] }).length ? locate(itRef.current, e.lngLat.toArray() as LngLat) : null

    /** Une rue photographiée par Panoramax, quand le calque Street View est affiché. */
    const streetLine = ({ point: { x, y } }: MapMouseEvent) =>
      map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ['rue'] }).length > 0

    /** Itinéraires locaux qui passent sous le pointeur. */
    const trailsAt = ({ point: { x, y } }: MapMouseEvent) => [
      ...new Set(map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ['sentiers'] }).flatMap((f) => (f.properties.noms as string).split('\n').filter(Boolean))),
    ]
    /** Au doigt, un appui passe aussi pour un survol : la bulle resterait en travers de la carte. */
    const hovers = matchMedia('(hover: hover)').matches
    /** Menu des randos : celle qui passe sous le pointeur. La rando ouverte d'abord, si plusieurs se superposent. */
    const tripAt = (e: MapMouseEvent): string | undefined => {
      const ids = map.queryRenderedFeatures(e.point, { layers: ['trace-prise'] }).map((f) => f.properties.trip as string)
      return ids.includes(st().trip.id) ? st().trip.id : ids[0]
    }
    const name = document.createElement('button')
    name.className = 'nom-carte'
    name.addEventListener('click', (e) => {
      e.stopPropagation()
      if (st().glance) st().openTrip(st().glance!)
    })
    const sign = new Marker({ element: name, anchor: 'bottom' })
    plate.current = sign
    /** Écrit son nom au-dessus du pointeur, ou en dessous tout en haut de la carte. */
    const showName = ({ point: { x, y }, lngLat }: MapMouseEvent, id: string) => {
      if (st().glance !== id) st().set({ glance: id })
      name.textContent = [st().trip, ...st().trips].find((t) => t.id === id)?.name || 'Sans nom'
      sign.setLngLat(lngLat).addTo(map)
      const half = name.offsetWidth / 2 + 8
      const inside = Math.max(half, Math.min(map.getContainer().clientWidth - half, x))
      sign.setOffset([inside - x, y < 60 ? 58 : -14])
    }
    let lit = ''
    /** Surligne les itinéraires survolés sur toute leur longueur. */
    const light = (names: string[]) => {
      if (lit === names.join('\n')) return
      lit = names.join('\n')
      map.setFilter('sentiers-vif', along(names))
    }

    map.on('mousemove', (e) => {
      // Pendant le survol, la carte ne sert qu'à regarder.
      if (st().flight) {
        tip.remove()
        map.getCanvas().style.cursor = ''
        return
      }
      if (press) {
        if (!press.moved && Math.hypot(e.point.x - press.at.x, e.point.y - press.at.y) < 5) return
        press.moved = true
        map.getCanvas().style.cursor = 'grabbing'
        ;(map.getSource('curseur') as GeoJSONSource).setData(point(e.lngLat.toArray() as LngLat, {}))
        return
      }
      if (st().listing) {
        const id = hovers ? tripAt(e) : undefined
        if (id) {
          showName(e, id)
          tip.remove()
          light([])
          map.getCanvas().style.cursor = 'pointer'
          return
        }
        if (hovers && st().glance) st().set({ glance: null })
      }
      const symbol = symbolAt(e)
      const r = symbol || st().listing ? null : routeAt(e)
      const trails = symbol || r || !hovers ? [] : trailsAt(e)
      light(trails)
      if (symbol) tip.setLngLat(symbol.at).setText(symbol.name).addTo(map)
      else if (trails.length) tip.setLngLat(e.lngLat).setText([...trails.slice(0, 4), ...(trails.length > 4 ? [`et ${trails.length - 4} autres`] : [])].join('\n')).addTo(map)
      else tip.remove()
      const cur = st().hover
      if (cur?.day !== r?.day || cur?.i !== r?.i) st().set({ hover: r && { day: r.day, i: r.i } })
      map.getCanvas().style.cursor = st().street ? 'crosshair' : symbol ? 'pointer' : r ? 'grab' : st().listing ? '' : streetLine(e) ? 'pointer' : 'crosshair'
    })
    map.on('mouseout', () => {
      tip.remove()
      light([])
      if (!press && st().hover && !st().flight) st().set({ hover: null })
      if (hovers && st().glance) st().set({ glance: null })
    })

    // Tirer le tracé pour le faire passer ailleurs.
    map.on('mousedown', (e) => {
      if (e.originalEvent.button !== 0 || st().flight || st().street || st().listing || symbolAt(e)) return
      const r = routeAt(e)
      if (!r) return
      e.preventDefault()
      press = { at: e.point, leg: r.leg, moved: false }
      window.addEventListener('mouseup', () => setTimeout(() => (press = null)), { once: true })
    })
    map.on('mouseup', (e) => {
      if (press?.moved) st().insertPoint(e.lngLat.toArray() as LngLat, { via: true }, press.leg)
    })

    map.on('click', (e) => {
      // Second clic d'un double-clic : ne pas poser un point de plus au même endroit.
      if (press?.moved || held || e.originalEvent.detail > 1 || st().flight) return
      const at = e.lngLat.toArray() as LngLat
      if (st().listing) {
        // À la souris, le nom est déjà là. Au doigt, un premier appui le montre, le second ouvre.
        const id = tripAt(e)
        if (id && (hovers || (st().glance === id && name.isConnected))) return st().openTrip(id)
        if (id) return showName(e, id)
        if (st().glance) st().set({ glance: null })
      }
      const symbol = symbolAt(e)
      // Fenêtre du trajet ouverte : cliquer à côté la referme, sans poser de point.
      if (st().voyage) {
        st().set({ voyage: null })
        return
      }
      // Street View ouvert : cliquer sur la carte change l'endroit d'où l'on regarde, rien d'autre.
      if (st().street) {
        st().set({ street: symbol ? { at: symbol.at, name: symbol.name } : { at } })
        return
      }
      if (symbol) {
        const { at: here, id } = symbol
        st().set({ pick: symbol.kind === 'refuges' ? { kind: 'refuge', at: here, id: Number(id) } : { kind: 'arret', at: here, id } })
        return
      }
      const r = st().listing ? null : routeAt(e)
      if (r) st().set({ pick: { kind: 'route', at: r.point, day: r.day, i: r.i, leg: r.leg } })
      else if (!st().listing && streetLine(e)) look(at)
      else if (st().pick) st().set({ pick: null })
      else if (!st().listing) st().addPoint(at)
    })

    // Regarder un lieu sans y poser de point : clic droit, ou appui long au doigt (iOS n'a pas de clic droit).
    const look = (at: LngLat) => st().set({ pick: { kind: 'point', at } })
    map.on('contextmenu', (e) => !st().street && !st().flight && look(e.lngLat.toArray() as LngLat))
    let held = false
    let hold: ReturnType<typeof setTimeout>
    map.on('touchstart', (e) => {
      held = false
      clearTimeout(hold)
      if (e.points.length > 1 || e.originalEvent.target !== map.getCanvas() || st().street || st().listing || st().flight) return
      hold = setTimeout(() => {
        held = true
        look(e.lngLat.toArray() as LngLat)
      }, 550)
    })
    for (const type of ['touchend', 'touchcancel', 'movestart'] as const) map.on(type, () => clearTimeout(hold))
    // Le clic qui suit l'appui long ne compte pas ; les suivants, si.
    map.on('touchend', () => setTimeout(() => (held = false), 400))

    map.on('moveend', () => {
      if (st().flight) return
      try {
        localStorage.setItem(VIEW, JSON.stringify({ center: map.getCenter().toArray(), zoom: map.getZoom() }))
      } catch {
        /* stockage bloqué */
      }
    })

    map.on('load', async () => {
      const px = 52
      await Promise.all(
        Object.keys(GLYPHS).flatMap((id) => [
          rasterize(symbolSvg(id), px).then((img) => map.addImage(id, img, { pixelRatio: 2 })),
          rasterize(symbolSvg(id, 24, true), px).then((img) => map.addImage(`${id}-ferme`, img, { pixelRatio: 2 })),
        ]),
      )
      const chevron =
        '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M4 2.5 8 6l-4 3.5" fill="none" stroke="#1b2230" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      map.addImage('sens', await rasterize(chevron, 28), { pixelRatio: 2 })
      const hatch =
        '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path fill="#c4161c" fill-opacity=".12" d="M0 0h32v32H0z"/><path d="M-8 8 8-8M0 32 32 0M24 40 40 24" stroke="#c4161c" stroke-opacity=".7" stroke-width="3"/></svg>'
      map.addImage('hachures', await rasterize(hatch, 32), { pixelRatio: 2 })
      setReady(true)
    })
    const placed = markers.current
    return () => {
      placed.clear()
      map.remove()
      mapRef.current = null
      setReady(false)
    }
  }, [])

  /* Tracé */
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const all = [{ trip, legs, days: itinerary.days }, ...others]
    const days = all.flatMap((t) =>
      t.days
        .filter((d) => d.coords.length > 1)
        .map((d) => ({
          type: 'Feature', geometry: { type: 'LineString', coordinates: d.coords },
          properties: { trip: t.trip.id, color: d.color, active: listing || activeDay === null || activeDay === d.index },
        })),
    )
    const pieces = all.flatMap(({ trip, legs }) =>
      legViews(trip, legs).flatMap((v) => {
        const [a, b] = [trip.waypoints[v.to - 1], trip.waypoints[v.to]]
        const leg = v.state?.leg
        const piece = (mode: LegMode, coordinates: LngLat[]) => ({
          type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { trip: trip.id, mode, provisoire: v.state?.status === 'loading' },
        })
        // Sans chemin connu, on dessine une ligne droite en pointillés.
        if (!leg) return [piece(v.mode === 'sentier' ? 'direct' : v.mode, [[a.lng, a.lat], [b.lng, b.lat]])]
        if (v.mode !== 'sentier' || !leg.trail) return [piece(v.mode, leg.coords)]
        const [from, to] = leg.trail
        return [
          piece('direct', leg.coords.slice(0, from + 1)),
          piece('sentier', leg.coords.slice(from, to + 1)),
          piece('direct', leg.coords.slice(to)),
        ].filter((p) => p.geometry.coordinates.length > 1)
      }),
    )
    ;(map.getSource('jours') as GeoJSONSource).setData(collection(days))
    ;(map.getSource('trace') as GeoJSONSource).setData(collection(pieces))
  }, [ready, itinerary, trip, legs, activeDay, listing, others])

  /* Repères : départ, étapes, points de passage */
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const seen = new Set<string>()
    trip.waypoints.forEach((w, i) => {
      seen.add(w.id)
      const day = i > 0 ? itinerary.days.find((d) => d.endIndex === i) : undefined
      const kind = i === 0 ? 'depart' : day ? 'etape' : w.via ? 'via' : 'passage'
      const flag = kind === 'depart' || kind === 'etape'
      const text = w.night?.place || label(w)
      const signature = [kind, text, day?.index].join('|')
      const at = displayPosition(trip, legs, i)
      const old = markers.current.get(w.id)
      if (old?.signature === signature) {
        old.marker.setLngLat(at)
        return
      }
      old?.marker.remove()
      const el = document.createElement('div')
      el.className = `repere repere-${kind}`
      const open = document.createElement('button')
      open.className = 'repere-ouvrir'
      open.setAttribute('aria-label', i === 0 ? `Départ : ${text}` : day ? `Arrivée du jour ${day.index + 1} : ${text}` : text)
      if (flag) {
        const num = document.createElement('span')
        num.className = 'repere-num'
        num.textContent = day ? String(day.index + 1) : 'Départ'
        if (day) num.style.background = day.color
        const name = document.createElement('span')
        name.className = 'repere-nom'
        name.textContent = text
        open.append(num, name)
      }
      const trash = document.createElement('button')
      trash.className = 'repere-supprimer'
      trash.title = 'Supprimer ce point'
      trash.setAttribute('aria-label', `Supprimer ${text}`)
      trash.innerHTML = TRASH
      // La carte ne doit y voir ni un déplacement du repère, ni un clic sur elle.
      for (const type of ['mousedown', 'touchstart', 'dblclick']) trash.addEventListener(type, (e) => e.stopPropagation())
      trash.addEventListener('click', (e) => {
        e.stopPropagation()
        // Le repère disparaît : le second clic d'un double-clic tomberait sur la carte et la ferait zoomer.
        map.doubleClickZoom.disable()
        setTimeout(() => mapRef.current?.doubleClickZoom.enable(), 500)
        useStore.getState().removePoint(w.id)
      })
      el.append(open, trash)
      const marker = new Marker({ element: el, draggable: true, anchor: flag ? 'bottom-left' : 'center' }).setLngLat(at).addTo(map)
      let dragged = false
      marker.on('dragstart', () => {
        dragged = true
      })
      marker.on('dragend', () => {
        setTimeout(() => (dragged = false))
        useStore.getState().movePoint(w.id, marker.getLngLat().toArray() as LngLat)
      })
      open.addEventListener('click', (e) => {
        e.stopPropagation()
        if (dragged) return
        const here = marker.getLngLat().toArray() as LngLat
        const { street, set } = useStore.getState()
        set(street ? { street: { at: here, name: text } } : { pick: { kind: 'waypoint', at: here, id: w.id } })
      })
      markers.current.set(w.id, { marker, signature })
    })
    for (const [id, { marker }] of markers.current)
      if (!seen.has(id)) {
        marker.remove()
        markers.current.delete(id)
      }
  }, [trip, legs, itinerary])

  /* Menu des randos : celle que l'on survole, sur la carte ou dans la liste, passe devant */
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    spotlight(map, listing ? glance : null)
    if (!listing || !glance) plate.current?.remove()
  }, [ready, listing, glance])

  /* Curseur du profil */
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    // Le survol a son propre repère, qui avance sans à-coups.
    const at = !flight && hover && itinerary.days[hover.day]?.coords[hover.i]
    ;(map.getSource('curseur') as GeoJSONSource).setData(at ? point(at, {}) : collection([]))
  }, [ready, hover, itinerary, flight])

  /* Fonds et calques */
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const show = (id: string, on: boolean) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    // Sans réseau, seul le Plan IGN a pu être téléchargé.
    const base = online ? layers.base : 'plan'
    show('top25', base === 'top25')
    show('top25-loin', base === 'top25')
    show('plan', base === 'plan')
    show('photo', base === 'photo')
    // Les deux autres fonds portent déjà leurs noms.
    show('lieux', base === 'photo')
    for (const id of ['pentes', 'balises', 'rue', 'refuges', 'gares'] as const) show(id, layers.on[id])
    show('trains', layers.on.gares)
    for (const id of ['sentiers-vif', 'sentiers-bord', 'sentiers', 'sentiers-nom']) show(id, layers.on.balises)
    for (const id of ['bivouac-non', 'bivouac-teinte', 'bivouac-bord', 'bivouac-doute']) show(id, layers.on.bivouac)
  }, [ready, layers, online])

  // Les tuiles qui manquaient sans réseau se redemandent à son retour.
  useEffect(() => {
    if (ready && online) for (const id of ['plan', 'top25']) mapRef.current?.refreshTiles(id)
  }, [ready, online])

  useEffect(() => {
    if (ready && mapRef.current) shade(mapRef.current, dark)
  }, [ready, dark])

  useFlightCamera(mapRef, relief, ready, itRef)
  useOverlays(mapRef, ready, itinerary)

  /* Lieu choisi : un anneau sur la carte, et la fiche ne doit pas le cacher */
  useEffect(() => {
    const map = mapRef.current
    if (!map || !pick) return
    const el = document.createElement('div')
    el.className = 'anneau'
    const ring = new Marker({ element: el }).setLngLat(pick.at).addTo(map)
    const { clientWidth: w, clientHeight: h } = map.getContainer()
    const p = map.project(pick.at)
    if (w < 600) {
      if (p.y > h * 0.35) map.panBy([0, p.y - h * 0.25], { duration: 250 })
    } else if (p.x < CARD_EDGE && p.y > 50) map.panBy([p.x - CARD_EDGE - 30, 0], { duration: 250 })
    return () => {
      ring.remove()
    }
  }, [pick])

  /* Visite guidée : le repère à cliquer */
  useEffect(() => {
    const map = mapRef.current
    if (!map || !beacon) return
    const el = document.createElement('button')
    el.className = 'balise-visite'
    el.setAttribute('aria-label', beacon.name)
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      beacon.act()
    })
    const marker = new Marker({ element: el }).setLngLat(beacon.at).addTo(map)
    return () => {
      marker.remove()
    }
  }, [beacon])

  /* Street View : le repère d'où l'on regarde, à glisser */
  useEffect(() => {
    const map = mapRef.current
    if (!map || !street) return
    const el = document.createElement('div')
    el.className = 'regard'
    el.title = 'Glissez ce repère pour regarder ailleurs'
    el.innerHTML = PERSON
    el.addEventListener('click', (e) => e.stopPropagation())
    const marker = new Marker({ element: el, draggable: true }).setLngLat(street.at).addTo(map)
    marker.on('dragend', () => useStore.getState().set({ street: { at: marker.getLngLat().toArray() as LngLat } }))
    return () => {
      marker.remove()
    }
  }, [street])

  /* À l'ouverture, le repère vient au milieu de la carte restée visible au-dessus de la fenêtre. */
  const looking = !!street
  useEffect(() => {
    const map = mapRef.current
    const at = useStore.getState().street?.at
    const frame = host.current?.parentElement?.querySelector('.street')
    if (!map || !looking || !at || !frame) return
    const el = map.getContainer()
    // Échelle, crédits et zoom restent au-dessus de la fenêtre.
    const measure = () => {
      const box = el.getBoundingClientRect()
      const covered = Math.max(0, box.bottom - frame.getBoundingClientRect().top)
      el.style.setProperty('--couvert', `${covered}px`)
      return { box, covered }
    }
    const { box, covered } = measure()
    const top = box.width < 600 ? 0 : 50
    map.easeTo({ center: at, zoom: Math.max(map.getZoom(), 15), offset: [0, (top - covered) / 2], duration: 400 })
    const watch = new ResizeObserver(measure)
    watch.observe(frame)
    watch.observe(el)
    return () => {
      watch.disconnect()
      el.style.removeProperty('--couvert')
    }
  }, [looking])

  /* Cadrage demandé */
  useEffect(() => {
    const map = mapRef.current
    const b = focus && bounds(focus.points)
    if (!map || !b) return
    // Le profil vient d'apparaître ou de partir : la carte n'a pas encore pris sa nouvelle taille.
    if (map.getCanvas().clientHeight !== map.getContainer().clientHeight) map.resize()
    if (distance(b[0], b[1]) < 50) map.easeTo({ center: b[0], zoom: Math.max(map.getZoom(), 14) })
    else map.fitBounds(b, { padding: framing(map, b), maxZoom: 15, duration: 600 })
  }, [focus])

  return <div ref={host} className="map" data-menu={listing || undefined} role="application" aria-label="Carte" />
}
