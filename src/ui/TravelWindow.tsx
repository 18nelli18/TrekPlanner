import { useEffect, useRef, useState } from 'react'
import type { LngLat, Side, TravelMode, TravelStep } from '../types'
import { uid, useStore } from '../store'
import { useItinerary } from '../useItinerary'
import type { Day } from '../lib/itinerary'
import { clock, dayDate, duration, km, shortDate } from '../lib/format'
import { label, searchPlaces, travelPlaces } from '../lib/names'
import { drive, editStep, isTown, lasting, pad, parkedCar, span, travelState } from '../lib/travel'
import type { Journey } from '../lib/transit'
import { PlaceField } from './PlaceField'
import { Timeline } from './Timeline'
import { Timetable } from './Timetable'
import { TravelIcon } from './TravelIcon'

/** Sur la route, les centaines de mètres n'apprennent rien. */
const whole = (m: number) => (m < 10000 ? km(m) : `${Math.round(m / 1000)}\u00a0km`)
const ceil5 = (h: number) => Math.ceil((h * 60) / 5 - 1e-6) / 12
const day = (date: string) => shortDate(dayDate(date, 0))

/** Fenêtre à côté de la feuille de route : chercher un trajet, puis le lire et le corriger. */
export function TravelWindow() {
  const side = useStore((s) => s.voyage)
  const id = useStore((s) => s.trip.id)
  const points = useStore((s) => s.trip.waypoints.length)
  const { days } = useItinerary()
  const { set } = useStore.getState()
  const box = useRef<HTMLElement>(null)
  const shown = side && points > (side === 'out' ? 0 : 1) ? side : null
  useEffect(() => {
    if (!shown) return
    box.current?.scrollTo(0, 0)
    // Le champ de lieu prend la main s'il est vide ; sinon la fenêtre, pour Échap et la lecture d'écran.
    const field = box.current?.querySelector<HTMLInputElement>('.place-field input')
    if (field && !field.value) field.focus()
    else box.current?.focus()
  }, [shown])
  if (!shown) return null
  return (
    <section ref={box} className="voyage" role="dialog" aria-label={shown === 'out' ? "Trajet d'aller" : 'Trajet de retour'} tabIndex={-1}>
      <header>
        <div role="tablist" aria-label="Sens du trajet">
          <button role="tab" aria-selected={shown === 'out'} onClick={() => set({ voyage: 'out' })}>Aller</button>
          {points > 1 && <button role="tab" aria-selected={shown === 'back'} onClick={() => set({ voyage: 'back' })}>Retour</button>}
        </div>
        <button className="close" onClick={() => set({ voyage: null })} aria-label="Fermer le trajet">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
      </header>
      <Travel key={`${id}-${shown}`} side={shown} days={days} />
    </section>
  )
}

function Travel({ side, days }: { side: Side; days: Day[] }) {
  const trip = useStore((s) => s.trip)
  const { setTravel, editPoint, update } = useStore.getState()
  const state = travelState(trip, days, side)
  const { travel, steps, base, hike, hikeName, walk, shift, date, meet, margin, problem, moved, other } = state
  const out = side === 'out'

  const [changing, setChanging] = useState(false)
  const [how, setHow] = useState<'transit' | 'car' | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState('')
  const parked = out ? null : parkedCar(trip)
  const searching = changing || !steps.length

  /** Une réponse peut arriver après que l'on a ouvert une autre rando. */
  const here = () => useStore.getState().trip.id === trip.id

  const save = (list: TravelStep[], found?: { date: string | null; hike: LngLat }) => {
    if (!here()) return
    setTravel(side, { steps: list, ...(found && { found, booked: false }) }, found && 'trajet')
    setChanging(false)
    setHow(null)
  }

  /** Coordonnées du domicile. Un texte tapé sans choisir de proposition prend la première. */
  const locate = async (): Promise<LngLat | null> => {
    if (base.at) return base.at
    const p = travelPlaces(await searchPlaces(base.place, new AbortController().signal))[0]
    if (!p || !here()) return null
    setTravel(!out && travel?.place === undefined ? 'out' : side, { place: p.name, at: [p.lng, p.lat] }, 'lieu')
    return [p.lng, p.lat]
  }
  const attempt = async (job: (at: LngLat) => Promise<void> | void, failure: string) => {
    setBusy(true)
    setTrouble('')
    try {
      const at = await locate()
      if (at) await job(at)
      else setTrouble('Ce lieu est introuvable en France. Choisissez-en un dans la liste, ou notez le trajet à la main.')
    } catch {
      setTrouble(failure)
    }
    setBusy(false)
  }

  const road = async (from: LngLat, to: LngLat, near: LngLat, names: [string, string], hours: (length: number) => number): Promise<TravelStep> => {
    const r = await drive(from, to, near)
    const start = hours(r.minutes / 60)
    const gap = r.gap > 300 ? `, route à ${km(r.gap)} ${out ? 'du départ' : "de l'arrivée"}` : ''
    return {
      id: uid(), mode: 'voiture', from: names[0], to: names[1], minutes: r.minutes, detail: `${whole(r.metres)}${gap}`,
      departure: pad(start), arrival: pad(start + r.minutes / 60),
    }
  }
  const byCar = () => attempt(async (at) => {
    setHow(null)
    const step = out
      // On arrive à l'heure du départ à pied, sans se mettre en route avant 5 h.
      ? await road(at, hike, hike, [base.place, hikeName], (length) => (shift ? 18 - length : Math.max(5, walk - length)))
      : await road(hike, at, hike, [hikeName, base.place], () => (shift ? 9 : ceil5(walk)))
    save([step], { date: null, hike })
  }, 'Le calcul de la route ne répond pas. Réessayez dans un instant.')
  const byTransit = (to: 'transit' | 'car') => attempt(() => setHow(to), 'La recherche de lieux ne répond pas. Réessayez dans un instant.')

  const choose = async (j: Journey, on: string) => {
    const list = j.steps.map((s) => ({ ...s, id: uid() }))
    const found = { date: on, hike }
    save(list, found)
    if (how !== 'car' || !parked) return
    // Puis la route depuis la voiture ; si elle ne se calcule pas, il reste une étape à compléter.
    const names: [string, string] = [label(trip.waypoints[0]), base.place]
    const last = await road(parked.at, base.at!, parked.at, names, () => ceil5(span(list).end!)).catch(
      (): TravelStep => ({ id: uid(), mode: 'voiture', from: names[0], to: names[1], departure: '', arrival: '', detail: '' }),
    )
    save([...list, last], found)
  }

  const add = (first: boolean, mode: TravelMode) => {
    const ends: [string, string] = out ? [base.place, hikeName] : [hikeName, base.place]
    const step: TravelStep = {
      id: uid(), mode, departure: '', arrival: '', detail: '',
      from: first || !steps.length ? ends[0] : steps.at(-1)!.to,
      to: first && steps.length ? steps[0].from : ends[1],
    }
    save(changing || !steps.length ? [step] : first ? [step, ...steps] : [...steps, step])
    setEditing(step.id)
  }
  const again = () => {
    setChanging(true)
    setHow(base.at ? 'transit' : null)
  }

  const apart = (
    <label className="check">
      <input id={`voyage-${side}-apart`} type="checkbox" checked={!!travel?.apart} onChange={(e) => setTravel(side, { apart: e.target.checked })} />
      {out ? 'Partir la veille' : 'Rentrer le lendemain'}
    </label>
  )

  if (searching) {
    const place = (
      <PlaceField
        id={`voyage-${side}`} label={out ? 'De' : 'Vers'} value={base.place} placeholder={out ? "D'où partez-vous ?" : 'Où rentrez-vous ?'}
        hint={base.at && isTown(base.place) ? `Avec une adresse, le trajet ${out ? 'commence à' : "va jusqu'à"} votre porte.` : undefined}
        onText={(text) => setTravel(side, { place: text, at: undefined }, 'lieu')}
        onPlace={(p) => setTravel(side, { place: p.name, at: [p.lng, p.lat] }, 'lieu')}
      />
    )
    const trail = (
      <div className="place-field">
        <span className="field-name">{out ? 'Vers' : 'De'}</span>
        <p><b>{hikeName}</b> <span className="quiet">{out ? 'départ de la rando' : 'arrivée de la rando'}</span></p>
      </div>
    )
    const goal = how === 'car' && parked ? parked.at : base.at
    const goalName = how === 'car' ? label(trip.waypoints[0]) : base.place
    const vague = how !== 'car' && isTown(base.place) ? (out ? 'start' : 'end') : undefined
    return (
      <>
        {changing && steps.length > 0 && (
          <p className="voyage-back"><button className="link" onClick={() => { setChanging(false); setHow(null) }}>Garder le trajet actuel</button></p>
        )}
        <div className="voyage-where">
          {out ? <>{place}{trail}</> : <>{trail}{place}</>}
          <div className="place-field">
            {out ? <label htmlFor="voyage-date">Jour 1</label> : <span className="field-name">Jour {days.length}</span>}
            <div className="voyage-date">
              {out ? (
                <input id="voyage-date" type="date" value={trip.startDate ?? ''} onChange={(e) => update((t) => ({ ...t, startDate: e.target.value || null }), 'date')} />
              ) : (
                <span>{trip.startDate ? day(date!) : 'Date pas encore choisie'}</span>
              )}
              {apart}
            </div>
          </div>
        </div>

        {base.place && (
          <div className="voyage-how">
            {parked && <p>Votre voiture est restée au départ, à {whole(parked.away)} à vol d'oiseau.</p>}
            <div className="ways">
              {parked && <button aria-pressed={how === 'car'} disabled={busy} onClick={() => byTransit('car')}><TravelIcon mode="train" />Rejoindre la voiture</button>}
              <button aria-pressed={how === 'transit'} disabled={busy} onClick={() => byTransit('transit')}><TravelIcon mode="train" />Train ou bus</button>
              <button aria-pressed={false} disabled={busy} onClick={byCar}><TravelIcon mode="voiture" />Voiture</button>
              <button aria-pressed={false} onClick={() => add(false, 'covoiturage')}><TravelIcon mode="autre" />À la main</button>
            </div>
            {busy && <p className="quiet" role="status">Calcul en cours…</p>}
            {trouble && <p className="warn">{trouble}</p>}
          </div>
        )}
        {how && goal && (
          <Timetable
            key={how} from={out ? goal : hike} to={out ? hike : goal} names={out ? [base.place, hikeName] : [hikeName, goalName]} vague={vague}
            date={date} after={out ? '06:00' : shift ? '08:00' : pad(ceil5(walk))} onChoose={choose}
          />
        )}
      </>
    )
  }

  const first = steps[0]
  const last = steps.at(-1)!
  return (
    <>
      <div className="voyage-sum">
        <div>
          <p className="voyage-times">{first.departure || '--:--'} – {last.arrival || '--:--'}</p>
          <p className="quiet">{[date && day(date), lasting(steps)].filter(Boolean).join(', ')}</p>
        </div>
        <button className="btn" onClick={again}>Changer de trajet</button>
      </div>

      {problem && (
        <div className="notice alert">
          <p>
            {problem === 'nuit' ? "Ce trajet n'arrive que le lendemain du jour 1."
              : problem === 'tard' ? `Vous arrivez à ${last.arrival}, après le départ à pied prévu à ${clock(walk)}.`
              : `Vous partez à ${first.departure}, avant l'arrivée à pied prévue vers ${clock(walk)}.`}
          </p>
          {problem === 'nuit' && <button className="btn" onClick={() => setTravel(side, { apart: true })}>Partir la veille</button>}
          {problem === 'tard' && <button className="btn" onClick={() => editPoint(trip.waypoints[0].id, { departure: pad(ceil5(meet!)) })}>Partir à pied à {pad(ceil5(meet!))}</button>}
        </div>
      )}
      {moved && (
        <div className="notice alert">
          <p>{out ? 'Le départ' : "L'arrivée"} de la rando a changé depuis : ce trajet ne va plus au bon endroit.</p>
        </div>
      )}
      {other && (
        <div className="notice">
          <p>
            {date
              ? `Ces horaires sont du ${day(other)} au lieu du ${day(date)} : ils restent à vérifier.`
              : `Ces horaires du ${day(other)} servent d'exemple. Choisissez la date de la rando pour avoir les vôtres.`}
          </p>
          <button className="btn" onClick={again}>{date ? 'Chercher à nouveau' : 'Choisir la date'}</button>
        </div>
      )}

      <div className="voyage-steps">
        <button className="add-step" onClick={() => add(true, 'autre')}><Plus />Ajouter une étape avant</button>
        <Timeline
          steps={steps} editing={editing} onOpen={setEditing}
          onEdit={(id, patch) => setTravel(side, { steps: editStep(steps, id, patch) }, `etape-${id}-${Object.keys(patch)[0]}`)}
          onRemove={(id) => { setEditing(null); save(steps.filter((s) => s.id !== id)) }}
        />
        <button className="add-step" onClick={() => add(false, 'autre')}><Plus />Ajouter une étape après</button>
      </div>
      {margin !== null && margin >= 0 && margin < 12 && (
        <p className="quiet voyage-note">{margin < 1 / 60 ? 'Aucune marge' : duration(margin)} {out ? "entre l'arrivée et le départ à pied" : "entre l'arrivée à pied et le départ"}.</p>
      )}
      {steps.some((s) => s.minutes) && <p className="quiet voyage-note">Temps de route calculé sans bouchon ni pause.</p>}

      <div className="voyage-more">
        <div>
          {apart}
          <label className="check">
            <input id={`voyage-${side}-billets`} type="checkbox" checked={!!travel?.booked} onChange={(e) => setTravel(side, { booked: e.target.checked })} />
            Billets pris
          </label>
        </div>
        <label htmlFor={`voyage-${side}-notes`}>Notes</label>
        <textarea
          id={`voyage-${side}-notes`} rows={2} placeholder="Numéro de réservation, parking, qui vient avec vous…"
          value={travel?.notes ?? ''} onChange={(e) => setTravel(side, { notes: e.target.value }, 'notes')}
        />
      </div>
    </>
  )
}

const Plus = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.500v11M4.500 10h11" /></svg>
