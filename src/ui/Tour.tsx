import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LngLat } from '../types'
import { endWelcome, useStore } from '../store'
import { beside, type Box } from '../lib/beside'
import { getRefuge, loadRefuges } from '../lib/refuges'
import { around } from '../lib/tiles'
import { useNarrow } from './useNarrow'

/* La rando d'essai : des Houches à la Flégère, avec une nuit à Bellachat. */
const START: LngLat = [6.7979, 45.8905]
const HUT: LngLat = [6.82962, 45.92217]
const HUT_ID = 311
const NEXT: LngLat = [6.8867, 45.9603]

type State = ReturnType<typeof useStore.getState>

interface Base {
  title: string
  /** `open` : la fiche ou le panneau de l'étape est ouvert, reste le second geste. */
  text: (touch: boolean, open: boolean) => string
  /** Ce qui reste éclairé. */
  show: (s: State) => string
  /** Ce qui répond à la souris ou au doigt. `null` : rien. */
  hit?: (s: State) => string | null
  enter?: (s: State) => void
  /** Étape réservée au téléphone. */
  narrow?: boolean
}
/** Soit un geste à faire, qui mène seul à l'étape suivante, soit quelque chose à regarder, avec un bouton « Suivant ». */
type Step = Base & ({ ask: (touch: boolean, open: boolean) => string; done: (s: State) => boolean } | { ask?: undefined; done?: undefined })

const BEACON = '.balise-visite'
const click = (touch: boolean) => (touch ? 'Touchez' : 'Cliquez sur')

const aim = (s: State, at: LngLat, name: string, act: () => void) => {
  s.set({ beacon: { at, name, act } })
  s.focusOn([START, HUT, NEXT])
}

const STEPS: Step[] = [
  {
    title: 'Créez une rando',
    text: () => 'Toutes vos randos se préparent à partir de cette liste.',
    ask: (t) => `${click(t)} « Nouvelle rando »`,
    show: () => '.trips-new .primary',
    done: (s) => !s.listing && !s.trip.waypoints.length,
  },
  {
    title: 'Posez le départ',
    text: (t) => `${t ? 'Toucher' : 'Cliquer sur'} la carte y pose un point. Ici, la gare des Houches.`,
    ask: (t) => `${click(t)} l'endroit indiqué`,
    show: () => '.map-area',
    hit: () => BEACON,
    enter: (s) => {
      // Notée avant d'être nommée : la rando d'essai ne s'enregistre jamais.
      s.set({ trial: s.trip.id })
      if (s.trip.name === 'Nouvelle rando') s.update((t) => ({ ...t, name: "Rando d'essai" }))
      aim(s, START, 'Gare des Houches', () => s.addPoint(START, { name: 'Gare des Houches' }))
    },
    done: (s) => s.trip.waypoints.length > 0,
  },
  {
    title: 'Choisissez où dormir',
    text: (_, open) =>
      open
        ? "La fiche vient de refuges.info, avec le contact pour réserver. Y dormir termine la journée."
        : 'Les symboles bruns sont des refuges et des cabanes.',
    ask: (t, open) => (open ? `${click(t)} « Dormir ici »` : `${click(t)} le refuge indiqué`),
    show: (s) => (s.pick ? '.card' : '.map-area'),
    hit: (s) => (s.pick ? '.card .actions .primary' : BEACON),
    enter: (s) =>
      aim(s, HUT, 'Refuge de Bellachat', () => {
        if (getRefuge(HUT_ID)) s.set({ pick: { kind: 'refuge', at: HUT, id: HUT_ID } })
        // refuges.info ne répond pas : la visite continue quand même.
        else s.sleepAt(HUT, 'Refuge de Bellachat', { place: 'Refuge de Bellachat', kind: 'refuge' })
      }),
    done: (s) => s.trip.waypoints.some((w) => w.night),
  },
  {
    title: 'Ajoutez un deuxième jour',
    text: () => 'Le tracé suit les sentiers tout seul. Le prochain point commence le jour 2, à partir du refuge.',
    ask: (t) => `${click(t)} l'endroit indiqué`,
    show: () => '.map-area',
    hit: () => BEACON,
    enter: (s) => aim(s, NEXT, 'La Flégère', () => s.addPoint(NEXT, { name: 'La Flégère' })),
    done: (s) => s.trip.waypoints.length > 2,
  },
  {
    title: 'Ouvrez une journée',
    text: (t) => (t ? 'Chaque jour a sa fiche.' : 'Chaque jour se déplie pour montrer son détail.'),
    ask: (t) => (t ? 'Touchez « 1 »' : 'Cliquez sur « Jour 1 »'),
    show: () => '.days .day-head, .card-tabs button:nth-child(2)',
    enter: (s) => s.set({ activeDay: null }),
    done: (s) => s.activeDay === 0,
  },
  {
    title: 'Le détail du jour',
    text: () => "Les heures de passage, la distance, le dénivelé et la durée se calculent seuls. C'est aussi là que se notent la nuit et les repas.",
    show: () => '.days .day.open, .carousel > .slide:nth-child(2)',
    hit: () => null,
  },
  {
    title: 'Ouvrez le profil',
    text: () => 'Cette vignette montre le relief du jour.',
    ask: () => 'Touchez la vignette',
    show: () => '.profile-mini, .profile',
    done: () => !!document.querySelector('.profile'),
    narrow: true,
  },
  {
    title: 'Le relief',
    text: (t) => `La courbe donne l'altitude, et ses couleurs la pente.${t ? '' : " En y passant la souris, l'endroit s'affiche sur la carte."}`,
    show: () => '.profile',
    hit: () => '.profile .plot',
  },
  {
    title: 'Ajoutez un calque',
    text: (_, open) =>
      open ? 'Celui-ci montre comment rejoindre le départ en train ou en bus.' : 'Fonds de carte, bivouac, sentiers balisés, photos : tout se choisit ici.',
    ask: (t, open) => (open ? 'Activez « Gares et arrêts »' : t ? 'Touchez le bouton des calques' : 'Cliquez sur « Calques »'),
    show: (s) => (s.layersOpen ? '#calques [data-calque=gares]' : '.layers-toggle'),
    enter: (s) => {
      s.set({ layersOpen: false })
      s.setLayers((l) => ({ ...l, on: { ...l.on, gares: false } }))
    },
    done: (s) => s.layers.on.gares,
  },
  {
    title: 'La rando en 3D',
    text: () => 'Ce bouton survole tout le tracé en relief, pour voir le terrain avant de partir.',
    show: () => '.fly',
    hit: () => null,
    enter: (s) => s.set({ layersOpen: false, activeDay: null }),
  },
  {
    title: 'Le partage',
    text: () => 'Cette icône crée une fiche à rouvrir sur ce site, ou un fichier GPX pour une montre ou un GPS.',
    show: () => '.share',
    hit: () => null,
  },
  {
    title: 'Retrouvez vos randos',
    text: () => "Elles s'enregistrent toutes seules dans ce navigateur.",
    ask: (t) => `${click(t)} « Mes randos »`,
    show: () => '.home',
    done: (s) => s.listing,
  },
]

/** Accueil de la première venue, puis visite guidée. */
export function Tour() {
  const tour = useStore((s) => s.tour)
  if (tour === 'accueil') return <Welcome />
  if (tour === 'visite') return <Visit />
  return null
}

function Modal({ title, children, onCancel }: { title: string; children: ReactNode; onCancel: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = box.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={box} className="accueil" aria-labelledby="titre-accueil"
      onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()}
      onCancel={(e) => { e.preventDefault(); onCancel() }}
    >
      <h2 id="titre-accueil">{title}</h2>
      {children}
    </dialog>
  )
}

function Welcome() {
  return (
    <Modal title="Bienvenue sur TrekPlanner" onCancel={() => endWelcome(false)}>
      <p>
        Planifiez facilement vos randonnées en itinérance : visualisez les refuges, les transports en commun accessibles, la réglementation du bivouac
        et plus encore, sur un seul et même site !
      </p>
      <div className="accueil-choix">
        <button className="btn primary" onClick={() => endWelcome(true)}>Faire le tour</button>
        <button className="btn" onClick={() => endWelcome(false)}>Ignorer</button>
      </div>
    </Modal>
  )
}

/** Partie visible d'un élément : un jour plus haut que le panneau n'est éclairé que là où on le voit. */
function seen(el: Element): Box {
  const r = el.getBoundingClientRect()
  let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom]
  const frame = el.parentElement?.closest('.sheet, .carousel, .panel, .map-area')?.getBoundingClientRect()
  left = Math.max(left, frame?.left ?? 0, 0)
  top = Math.max(top, frame?.top ?? 0, 0)
  right = Math.min(right, frame?.right ?? innerWidth, innerWidth)
  bottom = Math.min(bottom, frame?.bottom ?? innerHeight, innerHeight)
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

const grow = (b: Box | null, by: number): Box | null =>
  b && b.width > 0 && b.height > 0 ? { left: b.left - by, top: b.top - by, width: b.width + 2 * by, height: b.height + 2 * by } : null

/** Tout l'écran, sauf `hole`. Ce qui est découpé laisse aussi passer les clics. */
const outside = (hole: Box | null) => {
  if (!hole) return undefined
  const { left: l, top: t } = hole
  const [r, b] = [l + hole.width, t + hole.height]
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`
}

interface Layout {
  /** Zone éclairée ; absente quand toute la carte l'est. */
  show: Box | null
  hit: Box | null
  /** Où se pose le doigt du curseur ; absent quand il n'y a rien à cliquer. */
  tip: { left: number; top: number } | null
  card: { left: number; top: number }
}

const HAND =
  'M9 1.8a1.9 1.9 0 0 0-1.9 1.9v10.1l-2.3-2.2a1.8 1.8 0 0 0-2.6 2.5l5 6.3a5.5 5.5 0 0 0 4.3 2h3.6a5.5 5.5 0 0 0 5.5-5.5v-5.3a1.7 1.7 0 0 0-3.3-.5 1.7 1.7 0 0 0-3.2-.6 1.7 1.7 0 0 0-3.2-.6V3.7A1.9 1.9 0 0 0 9 1.8z'
/** Sur un bouton, le doigt se pose sous le milieu, pour laisser lire le libellé. */
const BELOW = 10
/** Dans une ligne large, ce que le doigt vise : l'interrupteur d'un calque, le nom d'un jour. */
const AIM = '[role=switch], .fluo'

function Visit() {
  const touch = useNarrow()
  const [steps] = useState(() => STEPS.filter((s) => touch || !s.narrow))
  const [at, setAt] = useState(0)
  const [layout, setLayout] = useState<Layout | null>(null)
  /** Clics à côté : chacun fait ressortir la consigne. */
  const [missed, setMissed] = useState(0)
  const card = useRef<HTMLElement>(null)
  const open = useStore((s) => !!s.pick || s.layersOpen)
  const before = useRef({ trip: useStore.getState().trip.id, gares: useStore.getState().layers.on.gares })
  const step = at < steps.length ? steps[at] : null

  useEffect(() => {
    void loadRefuges(around(HUT, 2000)).catch(() => {})
    return () => useStore.getState().set({ beacon: null })
  }, [])

  useEffect(() => {
    const s = useStore.getState()
    s.set({ beacon: null })
    setMissed(0)
    if (!step) return tidy()
    step.enter?.(s)
    card.current?.focus({ preventScroll: true })
    let aimed: Element | null = null
    let drawn = ''
    let frame = 0
    // La carte bouge, les fiches glissent, la fenêtre change de taille : on suit la cible à chaque image.
    const follow = () => {
      const now = useStore.getState()
      if (step.done?.(now)) return setAt(at + 1)
      const target = document.querySelector(step.show(now))
      if (target && target !== aimed) target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      aimed = target
      const wanted = step.hit ? step.hit(now) : step.show(now)
      const reach = wanted === null ? null : document.querySelector(wanted)
      const onMap = !!target?.matches('.map-area')
      const show = target && grow(seen(target), onMap ? 0 : 5)
      const hit = reach && grow(seen(reach), 4)
      const spot = reach && grow(seen(reach.querySelector(AIM) ?? reach), 0)
      const box = card.current!.getBoundingClientRect()
      const next: Layout = {
        show: show && !onMap ? show : null,
        hit,
        tip: step.ask && spot ? { left: spot.left + spot.width / 2, top: spot.top + spot.height / 2 + (onMap ? 0 : BELOW) } : null,
        // Sur la carte, la fiche suit le repère. Un téléphone n'a pas la place : elle va dessous, sur les fiches.
        card: beside(onMap && !touch && reach ? grow(seen(reach), 12) : show, box, { width: innerWidth, height: innerHeight }),
      }
      const key = JSON.stringify(next)
      if (key !== drawn) {
        drawn = key
        setLayout(next)
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [at, step, touch])

  /** Efface la rando d'essai, et rend la rando ouverte et les calques comme la visite les a trouvés. */
  function tidy() {
    const s = useStore.getState()
    const { trip, gares } = before.current
    s.setLayers((l) => ({ ...l, on: { ...l.on, gares } }))
    s.set({ beacon: null, pick: null, hover: null, layersOpen: false, listing: true, activeDay: null })
    if (s.trip.id === trip) return
    const back = s.trips.find((t) => t.id === trip)
    if (back) s.loadTrip(back)
    else s.newTrip()
    s.set({ trial: null })
    s.overview()
  }
  const leave = () => useStore.getState().set({ tour: null })
  const quit = () => {
    tidy()
    leave()
  }
  const quitRef = useRef(quit)
  quitRef.current = quit
  const over = !step
  useEffect(() => {
    if (over) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      quitRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [over])

  if (!step)
    return (
      <Modal title="À vous de jouer" onCancel={leave}>
        <p>La rando d'essai est effacée. Pour revoir la visite, ouvrez le menu de l'engrenage, en haut de « Mes randos ».</p>
        <div className="accueil-choix">
          <button className="btn primary" onClick={leave}>Terminer</button>
        </div>
      </Modal>
    )
  return (
    <div className="visite">
      <div className="visite-garde" style={{ clipPath: outside(layout?.hit ?? null) }} onClick={() => setMissed(missed + 1)} />
      {layout?.show && <div className="visite-cadre" data-regarder={!step.ask || undefined} style={layout.show} />}
      <section
        ref={card} className="visite-fiche" role="dialog" aria-label="Visite guidée" aria-describedby="visite-texte visite-geste" tabIndex={-1}
        style={layout ? layout.card : { visibility: 'hidden' }}
      >
        <small>Étape {at + 1} sur {steps.length}</small>
        <h2>{step.title}</h2>
        <p id="visite-texte">{step.text(touch, open)}</p>
        <p id="visite-geste" key={missed} className="visite-geste" data-faire={!!step.ask || undefined} data-rappel={missed > 0 || undefined}>
          {step.ask ? step.ask(touch, open) : 'Regardez, puis « Suivant »'}
        </p>
        <footer>
          <button className="link" onClick={quit}>Quitter la visite</button>
          {!step.ask && <button className="btn primary" onClick={() => setAt(at + 1)}>Suivant</button>}
        </footer>
      </section>
      {layout?.tip && (
        <div className="visite-curseur" style={layout.tip} aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d={HAND} /></svg>
        </div>
      )}
    </div>
  )
}
