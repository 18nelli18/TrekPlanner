import { create } from 'zustand'
import type { LegState, LngLat, Night, Side, Travel, Trip, Waypoint } from './types'
import { adoptLeg, computeLeg } from './lib/routing'
import { displayPosition, legViews, reversed } from './lib/itinerary'
import { distance, nearestOnLine } from './lib/geo'
import { toponym } from './lib/names'
import { loadSaved } from './lib/offline'
import { fromTrek } from './lib/trek'
import { emptyTravel, reversedTravel } from './lib/travel'

const TRIPS = 'trace.trips'
const CURRENT = 'trace.current'
const LAYERS = 'trace.layers'
const TOUR = 'trace.visite'

export type BaseMap = 'top25' | 'plan' | 'photo'
export type OverlayId = 'refuges' | 'gares' | 'photos' | 'rue' | 'balises' | 'pentes' | 'bivouac'

export interface LayerPrefs {
  base: BaseMap
  on: Record<OverlayId, boolean>
  refugeKinds: Record<string, boolean>
  stopKinds: Record<string, boolean>
  googleKey: string
}

/** Ce que la personne regarde : un point libre, un refuge, un arrêt, un endroit du tracé. */
export type Pick =
  | { kind: 'point'; at: LngLat; name?: string }
  | { kind: 'waypoint'; at: LngLat; id: string }
  | { kind: 'route'; at: LngLat; day: number; i: number; leg: number }
  | { kind: 'refuge'; at: LngLat; id: number }
  | { kind: 'arret'; at: LngLat; id: string }

export interface ViewerItem {
  id: string
  title: string
  credit: string
  link: string
  image?: string
  /** Version légère, montrée dans la fiche et pendant le chargement de `image`. */
  small?: string
  /** Image d'origine, si `image` n'existe pas à cette taille. */
  original?: string
  /** Page Wikimedia Commons où lire auteur et licence, quand `credit` est vide. */
  page?: number
  /** Visionneuse Panoramax embarquée. */
  frame?: string
}

interface State {
  trips: Trip[]
  trip: Trip
  past: Trip[]
  future: Trip[]
  legs: Record<string, LegState>
  /** Menu « Mes randos » ouvert : la carte montre le tracé de toutes les randos, sans leurs repères. */
  listing: boolean
  /** Dans ce menu, la rando survolée, sur la carte ou dans la liste. */
  glance: string | null
  activeDay: number | null
  pick: Pick | null
  /** Curseur partagé entre le profil et la carte. */
  hover: { day: number; i: number } | null
  viewer: { items: ViewerItem[]; index: number } | null
  /** Fenêtre du trajet ouverte, sur l'aller ou sur le retour. */
  voyage: Side | null
  /** Fenêtre Street View : l'endroit d'où l'on regarde. */
  street: { at: LngLat; name?: string } | null
  /** Survol du tracé en 3D. */
  flight: boolean
  layers: LayerPrefs
  /** Panneau des calques déplié. */
  layersOpen: boolean
  /** Accueil de la première venue, ou visite guidée en cours. */
  tour: 'accueil' | 'visite' | null
  /** Rando d'essai de la visite : jamais enregistrée ni montrée dans la liste. */
  trial: string | null
  /** Repère de la visite, à cliquer sur la carte. */
  beacon: { at: LngLat; name: string; act: () => void } | null
  layerStatus: Partial<Record<OverlayId, string>>
  /** Demande de cadrage de la carte. */
  focus: { points: LngLat[]; n: number } | null

  update: (fn: (t: Trip) => Trip, tag?: string) => void
  undo: () => void
  redo: () => void
  addPoint: (at: LngLat, extra?: Partial<Waypoint>) => void
  insertPoint: (at: LngLat, extra?: Partial<Waypoint>, leg?: number) => void
  movePoint: (id: string, at: LngLat) => void
  removePoint: (id: string) => void
  /** Parcourt la rando dans l'autre sens. */
  reverse: () => void
  editPoint: (id: string, patch: Partial<Waypoint>, tag?: string) => void
  setNight: (id: string, patch: Partial<Night> | null, tag?: string) => void
  sleepAt: (at: LngLat, name: string, night: Partial<Night>) => void
  setTravel: (side: Side, patch: Partial<Travel>, tag?: string) => void
  newTrip: () => void
  openTrip: (id: string) => void
  loadTrip: (t: Trip) => void
  /** Ouvre une fiche .trek. Lève une `TrekError` si elle est illisible. */
  importTrip: (content: string) => void
  duplicateTrip: (id: string) => void
  deleteTrip: (id: string) => void
  setLayers: (fn: (l: LayerPrefs) => LayerPrefs) => void
  setStatus: (id: OverlayId, text: string) => void
  focusOn: (points: LngLat[]) => void
  /** Cadre la carte sur toutes les randos. */
  overview: () => void
  set: (patch: Partial<State>) => void
}

export const uid = () => Math.random().toString(36).slice(2, 10)

export const emptyNight = (): Night => ({ place: '', kind: null, booked: false, notes: '' })

function blankTrip(): Trip {
  return {
    id: uid(),
    name: 'Nouvelle rando',
    startDate: null,
    pace: { flat: 4, up: 300, down: 500, rest: 10 },
    preference: 'balise',
    waypoints: [],
    updatedAt: Date.now(),
  }
}

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}

const defaultLayers: LayerPrefs = {
  base: 'top25',
  on: { refuges: true, gares: false, photos: false, rue: false, balises: false, pentes: false, bivouac: false },
  refugeKinds: { garde: true, cabane: true, gite: true, eau: true, danger: false },
  stopKinds: { train: true, car: true, cable: true, bateau: true },
  googleKey: '',
}

const trips = read<Trip[]>(TRIPS, [])
/** Un calque ajouté depuis la dernière visite manque dans les préférences gardées : il prend sa valeur par défaut. */
const saved = read<Partial<LayerPrefs>>(LAYERS, {})
const initial = trips.find((t) => t.id === read<string>(CURRENT, '')) ?? trips[0] ?? blankTrip()

let lastTag = ''
let lastTagAt = 0

export const useStore = create<State>((set, get) => {
  const commit = (trip: Trip, history: Partial<State> = {}) => {
    // Toute modification ramène à la rando : on ne change pas un tracé dont les repères sont cachés.
    set({ trip: { ...trip, updatedAt: Date.now() }, listing: false, flight: false, ...history })
    void ensureLegs()
  }

  const wanted = () => {
    const { trip, legs } = get()
    return new Set(legViews(trip, legs).map((v) => v.key))
  }

  /** Lance le calcul de chaque tronçon qui n'a pas encore de tracé. */
  async function ensureLegs() {
    const { trip, legs } = get()
    for (const v of legViews(trip, legs)) {
      if (v.state) continue
      const a = trip.waypoints[v.to - 1]
      const b = trip.waypoints[v.to]
      const emit = (s: LegState) => set((st) => ({ legs: { ...st.legs, [v.key]: s } }))
      emit({ status: 'loading' })
      void computeLeg(v.key, [a.lng, a.lat], [b.lng, b.lat], v.mode, trip.preference, emit, () => wanted().has(v.key)).then(
        () => {
          // Tronçon abandonné en cours de route : on l'oublie pour pouvoir le recalculer plus tard.
          if (get().legs[v.key]?.status === 'loading')
            set((st) => {
              const { [v.key]: _, ...rest } = st.legs
              return { legs: rest }
            })
        },
      )
    }
  }

  /** Cherche le nom IGN d'un point posé à la main. N'entre pas dans l'historique d'annulation. */
  function nameLater(id: string, at: LngLat) {
    void toponym(at)
      .then((name) => {
        if (!name) return
        const patch = (t: Trip): Trip => ({
          ...t,
          waypoints: t.waypoints.map((w) => (w.id === id && w.lng === at[0] && w.lat === at[1] ? { ...w, autoName: name } : w)),
        })
        set((s) => ({ trip: patch(s.trip), past: s.past.map(patch), future: s.future.map(patch) }))
      })
      .catch(() => {})
  }

  const make = (at: LngLat, extra: Partial<Waypoint>): Waypoint => {
    const w: Waypoint = { id: uid(), lng: at[0], lat: at[1], mode: 'sentier', ...extra }
    if (!w.name && !w.via) nameLater(w.id, at)
    return w
  }

  return {
    trips,
    trip: initial,
    past: [],
    future: [],
    legs: {},
    // L'application s'ouvre sur la liste des randos.
    listing: true,
    glance: null,
    activeDay: null,
    pick: null,
    hover: null,
    viewer: null,
    street: null,
    voyage: null,
    flight: false,
    layers: { ...defaultLayers, ...saved, on: { ...defaultLayers.on, ...saved.on } },
    layersOpen: false,
    tour: trips.length || read(TOUR, false) ? null : 'accueil',
    trial: null,
    beacon: null,
    layerStatus: {},
    focus: null,

    update: (fn, tag) => {
      const { trip, past } = get()
      const next = fn(trip)
      if (next === trip) return
      const now = Date.now()
      const merge = !!tag && tag === lastTag && now - lastTagAt < 2000
      lastTag = tag ?? ''
      lastTagAt = now
      commit(next, { past: merge ? past : [...past.slice(-79), trip], future: [] })
    },
    undo: () => {
      const { past, future, trip } = get()
      if (!past.length) return
      lastTag = ''
      commit(past[past.length - 1], { past: past.slice(0, -1), future: [trip, ...future], pick: null, hover: null })
    },
    redo: () => {
      const { past, future, trip } = get()
      if (!future.length) return
      lastTag = ''
      commit(future[0], { past: [...past, trip], future: future.slice(1), pick: null, hover: null })
    },

    addPoint: (at, extra = {}) => {
      const w = make(at, extra)
      get().update((t) => ({ ...t, waypoints: [...t.waypoints, w] }))
    },
    insertPoint: (at, extra = {}, leg) => {
      const { trip, legs } = get()
      if (trip.waypoints.length < 2) return get().addPoint(at, extra)
      const views = legViews(trip, legs)
      let to = leg
      if (to === undefined) {
        let best = Infinity
        for (const v of views) {
          const a = trip.waypoints[v.to - 1]
          const b = trip.waypoints[v.to]
          const line = v.state?.leg?.coords ?? [[a.lng, a.lat] as LngLat, [b.lng, b.lat] as LngLat]
          const n = nearestOnLine(at, line)
          if (n && n.distance < best) {
            best = n.distance
            to = v.to
          }
        }
      }
      const w = make(at, { mode: trip.waypoints[to!].mode, ...extra })
      get().update((t) => ({ ...t, waypoints: [...t.waypoints.slice(0, to), w, ...t.waypoints.slice(to)] }))
    },
    movePoint: (id, at) => {
      nameLater(id, at)
      get().update((t) => ({
        ...t,
        waypoints: t.waypoints.map((w) =>
          w.id === id ? { ...w, lng: at[0], lat: at[1], name: undefined, autoName: undefined } : w,
        ),
      }))
    },
    removePoint: (id) => {
      get().update((t) => {
        const i = t.waypoints.findIndex((w) => w.id === id)
        if (i < 0) return t
        const rest = t.waypoints.filter((w) => w.id !== id)
        // Le nouveau départ hérite de l'heure de départ et des repas du jour.
        if (i === 0 && rest[0]) {
          const { departure, meals } = t.waypoints[0]
          rest[0] = { ...rest[0], departure: rest[0].departure ?? departure, meals: rest[0].meals ?? meals }
        }
        return { ...t, waypoints: rest }
      })
      set({ pick: null, hover: null })
    },
    reverse: () => {
      const { trip, activeDay } = get()
      const days = trip.waypoints.slice(1, -1).filter((w) => w.night).length + 1
      get().update((t) => ({ ...t, waypoints: reversed(t.waypoints), travel: reversedTravel(t.travel) }))
      // Le jour ouvert reste le même bout de chemin.
      set({ pick: null, hover: null, activeDay: activeDay === null ? null : days - 1 - activeDay })
    },
    editPoint: (id, patch, tag) =>
      get().update((t) => ({ ...t, waypoints: t.waypoints.map((w) => (w.id === id ? { ...w, ...patch } : w)) }), tag),
    setNight: (id, patch, tag) =>
      get().update(
        (t) => ({
          ...t,
          waypoints: t.waypoints.map((w) =>
            w.id === id ? { ...w, night: patch === null ? undefined : { ...(w.night ?? emptyNight()), ...patch } } : w,
          ),
        }),
        tag,
      ),
    sleepAt: (at, name, night) => {
      const { trip, legs } = get()
      const full = { ...emptyNight(), ...night }
      // Déjà un point ici : on y ajoute la nuit au lieu d'en créer un second.
      const near = trip.waypoints.findIndex((_, i) => i > 0 && distance(displayPosition(trip, legs, i), at) < 80)
      if (near > 0) {
        const id = trip.waypoints[near].id
        get().update((t) => ({
          ...t,
          waypoints: t.waypoints.map((w) => (w.id === id ? { ...w, name: name || w.name, via: undefined, night: full } : w)),
        }))
        return
      }
      const extra = { name: name || undefined, night: full }
      const views = legViews(trip, legs)
      let hit: { to: number; distance: number } | null = null
      for (const v of views) {
        const n = v.state?.leg && nearestOnLine(at, v.state.leg.coords)
        if (n && (!hit || n.distance < hit.distance)) hit = { to: v.to, distance: n.distance }
      }
      const last = trip.waypoints.at(-1)
      const toEnd = last ? distance([last.lng, last.lat], at) : 0
      // Près du tracé, et plus près de lui que de son arrivée : l'étape se coupe là. Sinon on prolonge.
      if (hit && hit.distance < 1000 && toEnd > hit.distance * 1.5 + 200) get().insertPoint(at, extra, hit.to)
      else get().addPoint(at, extra)
    },
    setTravel: (side, patch, tag) =>
      get().update((t) => ({ ...t, travel: { ...t.travel, [side]: { ...(t.travel?.[side] ?? emptyTravel()), ...patch } } }), tag && `${side}-${tag}`),

    newTrip: () => get().loadTrip(blankTrip()),
    openTrip: (id) => {
      const { trip, trips } = get()
      set({ listing: false })
      // La rando déjà ouverte garde ses derniers changements et ce que l'on peut annuler.
      if (id === trip.id) {
        if (trip.waypoints.length) get().focusOn(trip.waypoints.map((w) => [w.lng, w.lat]))
        return
      }
      const t = trips.find((x) => x.id === id)
      if (t) get().loadTrip(t)
    },
    loadTrip: (trip) => {
      lastTag = ''
      set({ past: [], future: [], pick: null, hover: null, activeDay: null, viewer: null, street: null, voyage: null, flight: false })
      set({ trip })
      void ensureLegs()
      if (trip.waypoints.length) get().focusOn(trip.waypoints.map((w) => [w.lng, w.lat]))
    },
    importTrip: (content) => {
      const { trip, legs } = fromTrek(content, uid)
      for (const [key, leg] of Object.entries(legs)) void adoptLeg(key, leg, trip.preference)
      set((s) => ({ listing: false, legs: { ...Object.fromEntries(Object.entries(legs).map(([key, leg]) => [key, { status: 'ready' as const, leg }])), ...s.legs } }))
      get().loadTrip(trip)
    },
    duplicateTrip: (id) => {
      const t = get().trips.find((x) => x.id === id)
      if (t) get().loadTrip({ ...structuredClone(t), id: uid(), name: `${t.name} (copie)`, updatedAt: Date.now() })
    },
    deleteTrip: (id) => {
      const rest = get().trips.filter((t) => t.id !== id)
      set({ trips: rest })
      persist()
      if (get().trip.id === id) get().loadTrip(rest[0] ?? blankTrip())
      if (get().listing) get().overview()
    },

    setLayers: (fn) => {
      const layers = fn(get().layers)
      set({ layers })
      try {
        localStorage.setItem(LAYERS, JSON.stringify(layers))
      } catch {
        /* stockage plein ou bloqué */
      }
    },
    setStatus: (id, text) =>
      set((s) => (s.layerStatus[id] === text ? s : { layerStatus: { ...s.layerStatus, [id]: text } })),
    // Aller voir un endroit précis met fin au survol.
    focusOn: (points) => set((s) => ({ flight: false, focus: { points, n: (s.focus?.n ?? 0) + 1 } })),
    overview: () => {
      const { trip, trips, legs } = get()
      const points = [trip, ...trips.filter((t) => t.id !== trip.id)].flatMap((t) => t.waypoints.map((w): LngLat => [w.lng, w.lat]))
      points.push(...legViews(trip, legs).flatMap((v) => v.state?.leg?.coords ?? []))
      if (points.length) get().focusOn(points)
    },
    set: (patch) => set(patch),
  }
})

function persist() {
  const { trips, trip } = useStore.getState()
  try {
    localStorage.setItem(TRIPS, JSON.stringify(trips))
    localStorage.setItem(CURRENT, JSON.stringify(trip.id))
  } catch {
    /* stockage plein ou bloqué */
  }
}

// Enregistrement automatique. Une rando vide et jamais renommée n'encombre pas la liste.
let timer: ReturnType<typeof setTimeout> | undefined
useStore.subscribe((s, prev) => {
  if (s.trip === prev.trip) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    const { trip, trips, trial } = useStore.getState()
    if (trip.id === trial) return
    const known = trips.some((t) => t.id === trip.id)
    if (!known && !trip.waypoints.length && trip.name === 'Nouvelle rando') return
    useStore.setState({ trips: known ? trips.map((t) => (t.id === trip.id ? trip : t)) : [trip, ...trips] })
    persist()
  }, 300)
})

export function start() {
  void loadSaved()
  const s = useStore.getState()
  s.loadTrip(s.trip)
  s.overview()
}

/** L'accueil ne se montre qu'une fois, quelle que soit la réponse. */
export function endWelcome(visit: boolean) {
  useStore.setState({ tour: visit ? 'visite' : null })
  try {
    localStorage.setItem(TOUR, 'true')
  } catch {
    /* stockage bloqué */
  }
}
