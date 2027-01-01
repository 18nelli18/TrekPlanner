import { useEffect, useState, type ReactNode } from 'react'
import type { LngLat, NightKind, WayStats } from '../types'
import { useStore } from '../store'
import { DEFAULT_DEPARTURE, withRest, type Day } from '../lib/itinerary'
import { climb, clock, dayDate, drop, duration, km, metres, shortDate } from '../lib/format'
import { distance } from '../lib/geo'
import { label } from '../lib/names'
import { loadRefuges, nightKindOf, type Refuge } from '../lib/refuges'
import { around } from '../lib/tiles'
import { Bivouac } from './Bivouac'
import { Meals } from './Meals'
import { Reverse } from './Reverse'

const KINDS: { id: NightKind; label: string }[] = [
  { id: 'refuge', label: 'Refuge' },
  { id: 'gite', label: 'Gîte' },
  { id: 'cabane', label: 'Cabane' },
  { id: 'bivouac', label: 'Bivouac' },
  { id: 'camping', label: 'Camping' },
  { id: 'hotel', label: 'Hôtel' },
  { id: 'autre', label: 'Autre' },
]

/** Une journée, dépliable dans la feuille de route. Sur téléphone (`card`), une fiche à elle seule, toujours dépliée. */
export function DayBlock({ day, last, only, startDate, card, foot }: {
  day: Day; last: boolean; only: boolean; startDate: string | null; card?: boolean; foot?: ReactNode
}) {
  const active = useStore((s) => s.activeDay === day.index)
  const open = card || active
  const rest = useStore((s) => s.trip.pace.rest)
  const { set, focusOn, editPoint, removePoint, setNight } = useStore.getState()

  const toggle = () => {
    set({ activeDay: open ? null : day.index, hover: null })
    if (!open && day.coords.length) focusOn(day.coords)
  }
  // Repliée, la journée ne montre que le départ et l'arrivée.
  const stops = day.stops.filter((s, i) => i === 0 || i === day.stops.length - 1 || (open && !s.waypoint.via))
  const transport = day.legs.some((l) => l.mode === 'transport')
  const head = (
    <>
      <span className="fluo" style={{ '--fluo': day.color } as React.CSSProperties}>
        Jour {day.index + 1}
        {!card && <svg className="day-toggle" viewBox="0 0 12 12" aria-hidden="true"><path d={open ? 'M1.5 6h9' : 'M1.5 6h9M6 1.5v9'} /></svg>}
      </span>
      {startDate && <span className="day-date">{shortDate(dayDate(startDate, day.index))}</span>}
      <span className="day-state">{day.failed ? 'Tronçon sans chemin' : day.pending ? 'Calcul du tracé…' : ''}</span>
    </>
  )

  return (
    <li className={`day${open ? ' open' : ''}${card ? ' slide' : ''}`}>
      {card ? <h2 className="day-head">{head}</h2> : <button className="day-head" aria-expanded={open} onClick={toggle}>{head}</button>}

      <div className="route">
        <ol className="stops">
          {stops.map((s, i) => (
            <li key={s.waypoint.id}>
              {i === 0 && open ? (
                <input
                  id={`depart-${day.index}`} type="time" aria-label="Heure de départ" value={day.start.departure ?? DEFAULT_DEPARTURE}
                  onChange={(e) => e.target.value && editPoint(day.start.id, { departure: e.target.value }, `depart-${day.index}`)}
                />
              ) : (
                <time>{clock(day.departure + withRest(s.t, rest))}</time>
              )}
              <button className="stop-name" onClick={() => focusOn([[s.waypoint.lng, s.waypoint.lat]])}>{label(s.waypoint)}</button>
              {open && i > 0 && (
                <button className="remove" onClick={() => removePoint(s.waypoint.id)} aria-label={`Supprimer ${label(s.waypoint)}`}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
                </button>
              )}
            </li>
          ))}
        </ol>
        {only && <Reverse />}
      </div>

      <p className={day.pending ? 'figures pending' : 'figures'}>
        <span>{km(day.distance)}</span>
        <span>{climb(day.up)}</span>
        <span>{drop(day.down)}</span>
        <span>{duration(day.hours)}</span>
      </p>

      {day.off > 0 && (
        <p className="off-trail">Dont {day.off < 1000 ? metres(Math.round(day.off / 10) * 10) : km(day.off)} hors sentier, en pointillés sur la carte.</p>
      )}
      {day.failed && (
        <p className="warn">Aucun chemin trouvé entre deux points. Rapprochez-les d'un sentier, ou ajoutez un point de passage entre les deux.</p>
      )}
      {open && (
        <div className="day-more">
          {Number.isFinite(day.high) && day.distance > 0 && (
            <p>Entre {metres(day.low)} et {metres(day.high)} d'altitude.{transport && ' Durée du trajet en transport non comptée.'}</p>
          )}
          {day.ways && <Ways ways={day.ways} off={day.off} />}
        </div>
      )}

      <NightField day={day} open={open} active={active} last={last} />
      <Meals day={day} open={open} onOpen={toggle} />

      {open && !last && (
        <button className="link merge" onClick={() => setNight(day.end.id, null)}>Fusionner avec le jour {day.index + 2}</button>
      )}
      {foot}
    </li>
  )
}

function Ways({ ways, off }: { ways: WayStats; off: number }) {
  const total = ways.sentier + ways.piste + ways.route + off
  if (!total) return null
  const parts = ([['de sentier', ways.sentier], ['de piste', ways.piste], ['de route', ways.route], ['hors sentier', off]] as [string, number][])
    .filter(([, m]) => m / total >= 0.01)
    .map(([name, m]) => `${Math.round((m / total) * 100)} % ${name}`)
  const hard = (['T4', 'T5', 'T6'] as const).flatMap((t) => (ways.sac[t] ? [`${t} sur ${km(ways.sac[t])}`] : []))
  return (
    <>
      <p>{parts.join(', ')}.</p>
      {hard.length > 0 && <p className="warn">Terrain alpin signalé : {hard.join(', ')}. Passages exposés ou raides possibles.</p>}
    </>
  )
}

function NightField({ day, open, active, last }: { day: Day; open: boolean; active: boolean; last: boolean }) {
  const { setNight } = useStore.getState()
  const w = day.end
  const n = w.night
  const id = `nuit-${day.index}`
  return (
    <section className={n?.place ? 'night set' : 'night'}>
      <label htmlFor={id}>Nuit</label>
      <input
        id={id} value={n?.place ?? ''} autoComplete="off"
        placeholder={last && !n ? 'Dernier jour, retour' : 'Où comptez-vous dormir ?'}
        onChange={(e) => setNight(w.id, { place: e.target.value }, `${w.id}-lieu`)}
      />
      {n?.booked && !open && <span className="booked">Réservé</span>}
      {!open && n?.notes && <p className="night-notes">{n.notes}</p>}
      {!open && n?.kind === 'bivouac' && <Bivouac at={[w.lng, w.lat]} alert />}
      {open && (
        <div className="night-more">
          {active && !n?.place && <Suggestions day={day} />}
          <div className="chips" role="radiogroup" aria-label="Type d'hébergement">
            {KINDS.map((k) => (
              <button key={k.id} role="radio" aria-checked={n?.kind === k.id} onClick={() => setNight(w.id, { kind: n?.kind === k.id ? null : k.id })}>
                {k.label}
              </button>
            ))}
          </div>
          {n?.kind === 'bivouac' && <Bivouac at={[w.lng, w.lat]} />}
          <label className="check">
            <input id={`${id}-reserve`} type="checkbox" checked={!!n?.booked} onChange={(e) => setNight(w.id, { booked: e.target.checked })} />
            Réservé
          </label>
          <textarea
            id={`${id}-notes`} rows={2} aria-label="Notes sur la nuit" placeholder="Téléphone, prix, code de la porte, point d'eau…"
            value={n?.notes ?? ''} onChange={(e) => setNight(w.id, { notes: e.target.value }, `${w.id}-notes`)}
          />
          {n?.url && <a href={n.url} target="_blank" rel="noopener">Fiche refuges.info</a>}
          {last && n && (
            <button className="link" onClick={() => setNight(w.id, null)}>Pas de nuit ce jour-là</button>
          )}
        </div>
      )}
    </section>
  )
}

/** Hébergements refuges.info à moins de 2,5 km de l'arrivée. */
function Suggestions({ day }: { day: Day }) {
  const w = day.end
  const [list, setList] = useState<(Refuge & { away: number })[]>([])
  const update = useStore((s) => s.update)
  useEffect(() => {
    let live = true
    const at: LngLat = [w.lng, w.lat]
    loadRefuges(around(at, 2500))
      .then((all) => {
        if (!live) return
        setList(
          all
            .filter((r) => (r.kind === 'garde' || r.kind === 'gite' || r.kind === 'cabane') && !r.closed)
            .map((r) => ({ ...r, away: distance(at, [r.lng, r.lat]) }))
            .filter((r) => r.away < 2500)
            .sort((a, b) => a.away - b.away)
            .slice(0, 4),
        )
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [w.lng, w.lat])

  const options = list.filter((r) => r.name !== w.night?.place)
  if (!options.length) return null
  const choose = (r: Refuge) =>
    update((t) => ({
      ...t,
      waypoints: t.waypoints.map((x) =>
        x.id === w.id
          ? { ...x, lng: r.lng, lat: r.lat, name: r.name, via: undefined, night: { ...(x.night ?? { booked: false, notes: '' }), place: r.name, kind: nightKindOf[r.kind], url: r.url } }
          : x,
      ),
    }))
  return (
    <div className="suggestions">
      <span>À proximité</span>
      {options.map((r) => (
        <button key={r.id} onClick={() => choose(r)}>
          {r.name} <small>{r.away < 100 ? 'sur place' : `à ${km(r.away)}`}</small>
        </button>
      ))}
    </div>
  )
}
