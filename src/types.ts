export type LngLat = [number, number]

/** Comment on rejoint ce point depuis le précédent. Un nouveau point suit les sentiers ; les deux autres viennent de randos plus anciennes. */
export type LegMode = 'sentier' | 'direct' | 'transport'

export type NightKind = 'refuge' | 'gite' | 'cabane' | 'bivouac' | 'camping' | 'hotel' | 'autre'

export interface Night {
  place: string
  kind: NightKind | null
  booked: boolean
  notes: string
  url?: string
}

/** Ce que l'on mange dans la journée, en texte libre. */
export interface Meals {
  breakfast?: string
  dinner?: string
}

export interface Waypoint {
  id: string
  lng: number
  lat: number
  /** Nom choisi par la personne, ou repris d'un refuge, d'une gare, d'une recherche. */
  name?: string
  /** Toponyme IGN trouvé automatiquement. */
  autoName?: string
  /** Point créé en tirant sur le tracé : n'apparaît pas dans la feuille de route. */
  via?: boolean
  mode: LegMode
  /** La présence d'une nuit termine la journée à ce point. */
  night?: Night
  /** Heure de départ de la journée qui commence ici, « HH:MM ». */
  departure?: string
  /** Repas de la journée qui commence ici. */
  meals?: Meals
}

export interface Pace {
  flat: number // km/h à plat
  up: number // m/h en montée
  down: number // m/h en descente
  rest: number // minutes de pause par heure de marche
}

/** « balise » suit les itinéraires de randonnée (OSM), « court » prend le plus court (BD TOPO). */
export type Preference = 'balise' | 'court'

export type TravelMode =
  | 'train' | 'car' | 'tram' | 'navette' | 'cable' | 'voiture' | 'covoiturage' | 'taxi' | 'bateau' | 'avion' | 'pied' | 'autre'

/** Un bout du voyage, sans changer de véhicule. Les heures sont « HH:MM », ou vides. */
export interface TravelStep {
  id: string
  mode: TravelMode
  from: string
  to: string
  departure: string
  arrival: string
  /** Numéro de train, ligne, parking, conducteur… */
  detail: string
  /** Durée calculée de la route : changer une heure décale l'autre. */
  minutes?: number
}

/** Le voyage jusqu'au départ à pied, ou depuis l'arrivée. */
export interface Travel {
  /** D'où l'on part, ou bien où l'on rentre. Absent au retour : comme à l'aller. */
  place?: string
  at?: LngLat
  /** Voyage la veille du premier jour, ou le lendemain du dernier. */
  apart: boolean
  steps: TravelStep[]
  booked: boolean
  notes: string
  /** Jour dont viennent les horaires, et bout de la rando qu'ils desservent. */
  found?: { date: string | null; hike: LngLat }
}

export type Side = 'out' | 'back'

export interface Trip {
  id: string
  name: string
  startDate: string | null
  travel?: Partial<Record<Side, Travel>>
  pace: Pace
  preference: Preference
  waypoints: Waypoint[]
  updatedAt: number
}

export interface WayStats {
  sentier: number
  piste: number
  route: number
  /** Mètres par cotation alpine (T1 à T6), quand OSM la connaît. */
  sac: Partial<Record<'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6', number>>
}

export interface Leg {
  coords: LngLat[]
  ele: number[]
  engine: 'balise' | 'ign' | 'direct'
  /** Premier et dernier index de `coords` sur un chemin connu ; avant et après, ligne droite jusqu'au point. */
  trail?: [number, number]
  ways?: WayStats
}

export interface LegState {
  status: 'loading' | 'ready' | 'failed'
  leg?: Leg
}
