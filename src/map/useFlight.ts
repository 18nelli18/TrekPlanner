import { useEffect, type RefObject } from 'react'
import { create } from 'zustand'
import { LngLat as GlLngLat, Marker, type CameraOptions, type Map as GlMap } from 'maplibre-gl'
import type { LngLat } from '../types'
import { useStore } from '../store'
import { bounds } from '../lib/geo'
import { bestSwing, buildFlight, clearance, moment, offset, pace, type Flight } from '../lib/flight'
import type { Itinerary } from '../lib/itinerary'
import { framing } from './framing'
import { EXAGGERATION, type Relief } from './relief'

interface State {
  path: Flight | null
  /** Mètres parcourus depuis le départ. */
  at: number
  playing: boolean
  /** La caméra se place et le relief se charge : on ne part pas tout de suite. */
  waiting: boolean
  speed: number
}

/** Ce que montre et commande la barre de lecture. `at` y avance une dizaine de fois par seconde. */
export const useFlight = create<State>(() => ({ path: null, at: 0, playing: false, waiting: true, speed: 1 }))

/** Le moteur en cours, commandé par la barre, le clavier et le profil. */
let engine: { toggle: () => void; seek: (m: number) => void } | null = null
export const toggleFlight = () => engine?.toggle()
export const seekFlight = (metres: number) => engine?.seek(metres)

/** Inclinaison depuis la verticale : assez pour voir l'horizon, pas assez pour se cacher derrière chaque bosse. */
const TILT = (70 * Math.PI) / 180
const APPROACH = 2200
const RETURN = 900
/** Au-delà, on part sans attendre les dernières tuiles. */
const PATIENCE = 5000

type View = Required<Pick<CameraOptions, 'zoom' | 'bearing' | 'pitch'>> & { center: LngLat; elevation: number }

const viewOf = (map: GlMap): View => ({
  center: map.getCenter().toArray() as LngLat, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), elevation: map.getCenterElevation(),
})
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const blend = (a: View, b: View, t: number): View => ({
  center: [mix(a.center[0], b.center[0], t), mix(a.center[1], b.center[1], t)],
  zoom: mix(a.zoom, b.zoom, t), pitch: mix(a.pitch, b.pitch, t), elevation: mix(a.elevation, b.elevation, t),
  // Par le plus court des deux côtés.
  bearing: a.bearing + ((((b.bearing - a.bearing) % 360) + 540) % 360 - 180) * t,
})
const ease = (t: number) => t * t * (3 - 2 * t)

/** Suit le tracé en relief, comme un drone derrière la personne qui marche. */
export function useFlightCamera(mapRef: RefObject<GlMap | null>, relief: RefObject<Relief | null>, ready: boolean, itinerary: RefObject<Itinerary>) {
  const flying = useStore((s) => s.flight)

  useEffect(() => {
    const map = mapRef.current
    if (!flying || !ready || !map) return
    const path = buildFlight(itinerary.current.days)
    if (!path) {
      useStore.getState().set({ flight: false })
      return
    }
    const set = useFlight.setState
    const wasInRelief = relief.current!.active
    const focus = useStore.getState().focus
    set({ path, at: 0, playing: true, waiting: true })
    map.stop()
    map.resize()
    relief.current!.raise()
    map.setCenterClampedToGround(false)

    const walker = document.createElement('div')
    walker.className = 'marcheur'
    const marker = new Marker({ element: walker, opacityWhenCovered: '0.45' }).setLngLat(moment(path, 0).at).addTo(map)

    const narrow = map.getContainer().clientWidth < 600
    const back = path.back * (narrow ? 1.25 : 1)
    const level = back * Math.cos(TILT)
    const reach = back * Math.sin(TILT)
    let at = 0
    let height = level
    /** Écart de la caméra par rapport à l'axe du chemin, en degrés. */
    let swing = 0
    let goal = { swing: 0, height: level }
    /** L'objectif adouci : passer par lui évite que la caméra ne parte d'un coup. */
    let soft = goal
    let judged = 0
    /** Vitesse atteinte, de 0 à 1 : on démarre et on s'arrête en douceur. */
    let drive = 0
    let from: { view: View; t: number; long: number } | null = { view: viewOf(map), t: 0, long: APPROACH }
    let arrived = 0
    /** Jusque-là, la caméra continue de se placer même à l'arrêt : on vient d'aller ailleurs sur le tracé. */
    let settling = 0

    /** Hauteur qu'il faudrait pour bien voir la personne depuis ce côté. */
    const need = (m: number, turn: number) => {
      const { at: here, aim, ele, bearing } = moment(path, m)
      const eye = offset(aim, bearing + 180 + turn, reach)
      const target = ele * EXAGGERATION
      // MapLibre répond 0 là où le relief n'est pas encore chargé.
      const ground = (share: number) => map.queryTerrainElevation([mix(here[0], eye[0], share), mix(here[1], eye[1], share)]) || null
      return clearance(level, target, map.queryTerrainElevation(here) || target, ground, back * 0.03)
    }

    /** Place de la caméra derrière le chemin. `dt` : secondes depuis l'image précédente. */
    const view = (m: number, dt: number): View => {
      const now = moment(path, m)
      const aim = now.ele * EXAGGERATION
      if (performance.now() - judged > 120) {
        judged = performance.now()
        // On juge aussi la vue un peu plus loin, pour se placer avant que la personne ne disparaisse.
        const { playing, speed } = useFlight.getState()
        const soon = (playing ? [0, 1.5, 3, 4.5] : [0]).map((s) => m + s * pace(path) * speed)
        goal = bestSwing(level, goal.swing, (turn) => Math.max(...soon.map((x) => need(x, turn))))
      }
      const slide = (from: number, to: number, time: number) => from + (to - from) * (1 - Math.exp(-dt / time))
      // Elle se dégage vite, et reprend sa place sans se presser.
      const time = goal.height > height ? 0.6 : 1.2
      soft = { swing: slide(soft.swing, goal.swing, 0.9), height: slide(soft.height, goal.height, time) }
      height = slide(height, soft.height, time)
      swing = slide(swing, soft.swing, 0.9)
      const eye = offset(now.aim, now.bearing + 180 + swing, reach)
      const o = map.calculateCameraOptionsFromTo(new GlLngLat(...eye), aim + height, new GlLngLat(...now.aim), aim)
      return { center: now.aim, zoom: o.zoom!, bearing: o.bearing!, pitch: Math.min(map.getMaxPitch(), o.pitch!), elevation: aim }
    }

    let told = 0
    const tell = (force = false) => {
      if (!force && performance.now() - told < 90) return
      told = performance.now()
      const now = moment(path, at)
      set({ at })
      useStore.getState().set({ hover: { day: now.day.index, i: now.i } })
    }

    let last = performance.now()
    let frame = 0
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000)
      last = now
      const { playing, waiting, speed } = useFlight.getState()
      if (waiting && !from) {
        arrived ||= now
        if (map.areTilesLoaded() || now - arrived > PATIENCE) set({ waiting: false })
      }
      const go = playing && !waiting && !from
      drive += ((go ? 1 : 0) - drive) * (1 - Math.exp(-dt / 0.35))
      if (go) {
        at = Math.min(path.total, at + pace(path) * speed * drive * dt)
        if (at >= path.total) set({ playing: false })
        tell(at >= path.total)
        marker.setLngLat(moment(path, at).at)
      }
      if (from) {
        from.t = Math.min(1, from.t + (dt * 1000) / from.long)
        map.jumpTo(blend(from.view, view(at, dt), ease(from.t)))
        if (from.t >= 1) from = null
      } else if (go || now < settling) map.jumpTo(view(at, dt))
    }
    tell(true)
    frame = requestAnimationFrame(tick)

    const play = (on: boolean) => {
      if (on && at >= path.total) {
        // Revoir : on repart du début sans refaire toute la rando à l'envers, une fois le relief chargé.
        at = 0
        from = null
        arrived = 0
        height = level
        swing = 0
        goal = soft = { swing, height }
        set({ waiting: true })
        // À l'arrêt, on a pu regarder ailleurs : la caméra revient se placer derrière le chemin.
      } else if (on && !from) from = { view: viewOf(map), t: 0, long: RETURN }
      // Un geste pendant l'approche rend la carte tout de suite.
      if (!on) from = null
      if (!on) drive = 0
      settling = 0
      set({ playing: on })
    }
    engine = {
      toggle: () => play(!useFlight.getState().playing),
      seek: (m) => {
        at = Math.max(0, Math.min(path.total, m))
        from = null
        settling = performance.now() + 4000
        marker.setLngLat(moment(path, at).at)
        tell(true)
      },
    }

    /* Toucher la carte met en pause et laisse regarder autour. Un simple clic relance. */
    const canvas = map.getCanvas()
    let paused = false
    const press = () => {
      paused = useFlight.getState().playing
      if (paused) play(false)
      settling = 0
    }
    const wheel = () => {
      if (useFlight.getState().playing) play(false)
      settling = 0
    }
    const click = () => !paused && play(true)
    canvas.addEventListener('pointerdown', press)
    canvas.addEventListener('wheel', wheel, { passive: true })
    map.on('click', click)
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).closest?.('button, input, textarea, select, summary')) return
      e.preventDefault()
      engine?.toggle()
    }
    window.addEventListener('keydown', key)

    return () => {
      cancelAnimationFrame(frame)
      engine = null
      canvas.removeEventListener('pointerdown', press)
      canvas.removeEventListener('wheel', wheel)
      map.off('click', click)
      window.removeEventListener('keydown', key)
      marker.remove()
      set({ path: null, playing: false })
      if (!mapRef.current) return
      useStore.getState().set({ hover: null })
      map.setCenterClampedToGround(true)
      map.resize()
      // Un autre cadrage vient d'être demandé : on lui laisse la carte, déjà à plat.
      if (useStore.getState().focus !== focus) {
        if (!wasInRelief) relief.current!.flatten()
        return
      }
      const b = bounds(path.at)!
      const over = map.cameraForBounds(b, { padding: framing(map, b), maxZoom: 15, bearing: 0 })
      if (wasInRelief) map.easeTo({ ...over, bearing: 0, pitch: 60, duration: 900 })
      else relief.current!.lower(over)
    }
  }, [flying, ready, mapRef, relief, itinerary])
}
