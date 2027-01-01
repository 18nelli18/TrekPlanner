import { useEffect } from 'react'
import { useStore } from '../store'
import { useTheme } from '../theme'
import { useItinerary } from '../useItinerary'
import { climb, dayDate, drop, duration, km, shortDate } from '../lib/format'
import { exampleTrip } from '../example'
import { Carousel } from './Carousel'
import { DayBlock } from './DayBlock'
import { PaceEditor } from './PaceEditor'
import { Reverse } from './Reverse'
import { Settings } from './Settings'
import { Share } from './Share'
import { TravelBlock } from './TravelBlock'
import { TripList } from './TripList'
import { useNarrow } from './useNarrow'
import { useOnline } from './useOnline'

export function TripPanel() {
  const listing = useStore((s) => s.listing)
  const trip = useStore((s) => s.trip)
  const activeDay = useStore((s) => s.activeDay)
  const itinerary = useItinerary()
  const narrow = useNarrow()
  const { update, setNight, loadTrip, overview, set } = useStore.getState()
  const { days } = itinerary
  const last = trip.waypoints.at(-1)

  const openList = () => {
    set({ listing: true, pick: null, hover: null, street: null, voyage: null })
    overview()
  }

  // Un jour fusionné ou supprimé ne peut pas rester ouvert.
  const count = days.length
  const lost = activeDay !== null && activeDay >= count
  useEffect(() => {
    if (lost) set({ activeDay: count ? count - 1 : null })
  }, [lost, count, set])

  const home = (
    <button className="btn home" onClick={openList}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.500 4-6 6 6 6" /></svg>
      Mes randos
    </button>
  )
  const tools = (
    <>
      {days.length > 0 && <Share />}
      <ThemeButton />
    </>
  )
  const head = (
    <>
      <header className="trip-head">
        <input
          id="nom-rando" className="trip-name" value={trip.name} aria-label="Nom de la rando"
          onChange={(e) => update((t) => ({ ...t, name: e.target.value }), 'nom')}
          onFocus={(e) => trip.name === 'Nouvelle rando' && e.target.select()}
        />
        <label className="trip-date">
          Départ le
          <input
            id="date-depart" type="date" value={trip.startDate ?? ''}
            onChange={(e) => update((t) => ({ ...t, startDate: e.target.value || null }), 'date')}
          />
          {trip.startDate && days.length > 1 && <span>retour {shortDate(dayDate(trip.startDate, days.length - 1))}</span>}
        </label>
        {days.length > 0 && (
          <dl className={itinerary.pending ? 'totals pending' : 'totals'}>
            <div><dd>{km(itinerary.distance)}</dd><dt>{days.length > 1 ? `en ${days.length} jours` : 'en 1 jour'}</dt></div>
            <div><dd>{climb(itinerary.up)}</dd><dt>de montée</dt></div>
            <div><dd>{drop(itinerary.down)}</dd><dt>de descente</dt></div>
            <div><dd>{duration(itinerary.hours)}</dd><dt>de marche</dt></div>
          </dl>
        )}
        {days.length > 0 && <Fly pending={itinerary.pending} />}
        {trip.waypoints.length > 0 && <PaceEditor />}
        {days.length > 1 && <Reverse text="Inverser le sens de la rando" />}
      </header>

      {trip.waypoints.length === 0 && (
        <div className="empty">
          <p>{narrow ? 'Touchez' : 'Cliquez sur'} la carte pour poser le départ, puis chaque lieu où vous voulez passer. Le tracé suit les sentiers.</p>
          <p>Pour finir une journée, {narrow ? 'touchez' : 'cliquez sur'} un refuge puis « Dormir ici », ou {narrow ? '' : 'sur '}le tracé puis « Terminer la journée ici ».</p>
          <button className="btn" onClick={() => loadTrip(exampleTrip())}>Ouvrir un exemple de 3 jours</button>
        </div>
      )}
      {trip.waypoints.length === 1 && <p className="empty">Départ posé. {narrow ? 'Touchez' : 'Cliquez sur'} la carte à l'endroit suivant.</p>}
      {last && <TravelBlock side="out" days={days} />}
    </>
  )
  const back = days.length > 0 && <TravelBlock side="back" days={days} />
  const foot = last && days.length > 0 && (
    <footer className="panel-foot">
      {last.night ? (
        <p>Jour {days.length + 1} : {narrow ? 'touchez' : 'cliquez sur'} la carte pour continuer.</p>
      ) : (
        <button className="btn" onClick={() => { setNight(last.id, {}); if (!narrow) set({ activeDay: null }) }}>
          Ajouter un jour {days.length + 1}
        </button>
      )}
    </footer>
  )

  if (listing)
    return (
      <aside className="panel" aria-label="Mes randos">
        <header className="panel-bar">
          <h1>Mes randos</h1>
          <ThemeButton />
          <Settings />
        </header>
        <TripList onDone={() => set({ listing: false })} />
      </aside>
    )
  if (narrow)
    return (
      <aside className="panel cards" aria-label="Feuille de route">
        <Carousel key={trip.id} home={home} recap={<><div className="panel-nav">{tools}</div>{head}{back}</>} foot={foot} days={days} startDate={trip.startDate} />
      </aside>
    )
  return (
    <aside className="panel" aria-label="Feuille de route">
      <nav className="panel-bar">{home}{tools}</nav>
      {head}
      <ol className="days">
        {days.map((d) => <DayBlock key={d.start.id} day={d} last={d.index === days.length - 1} only={days.length === 1} startDate={trip.startDate} />)}
      </ol>
      {foot}
      {back}
    </aside>
  )
}

/** Lance le survol de toute la rando. */
function Fly({ pending }: { pending: boolean }) {
  const flight = useStore((s) => s.flight)
  const online = useOnline()
  const { set } = useStore.getState()
  return (
    <button
      className="btn fly" aria-pressed={flight} disabled={pending || !online} title={online ? undefined : 'Le relief demande du réseau'}
      onClick={() => set(flight ? { flight: false } : { flight: true, activeDay: null, pick: null, hover: null, street: null, voyage: null, viewer: null })}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1.800 15.500 7 6.500l3.300 5.700M8.800 9.600 12.200 4l6 11.500z" /></svg>
      {flight ? 'Quitter la 3D' : 'Explorer en 3D'}
    </button>
  )
}

function ThemeButton() {
  const { dark, toggle } = useTheme()
  const name = dark ? 'Passer en mode clair' : 'Passer en mode sombre'
  return (
    <button className="theme" onClick={toggle} aria-label={name} title={name}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d={dark ? 'M10 6.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M10 1.800v1.700M10 16.500v1.700M1.800 10h1.700M16.500 10h1.700M4.200 4.200l1.200 1.200M14.600 14.600l1.200 1.200M15.800 4.200l-1.200 1.200M5.400 14.600l-1.200 1.200' : 'M16.800 11.900A7.200 7.200 0 0 1 8.100 3.200a7.200 7.200 0 1 0 8.700 8.700z'} />
      </svg>
    </button>
  )
}
