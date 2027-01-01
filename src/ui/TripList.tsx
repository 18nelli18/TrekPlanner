import { useEffect, useState } from 'react'
import type { Trip } from '../types'
import { useStore } from '../store'
import { findTrips } from '../lib/find'
import { dayDate, megabytes, shortDate } from '../lib/format'
import { OpenTrek } from './OpenTrek'
import { cancelSave, canSave, removeSaved, routeOf, saveTrip, useOffline } from '../lib/offline'

/** Transitous demande un code public et un moyen de contact sur le site. */
const REPO = 'https://github.com/18nelli18/TrekPlanner'

const nights = (n: number) => (n === 0 ? 'à la journée' : n === 1 ? '1 nuit' : `${n} nuits`)

export function TripList({ onDone }: { onDone: () => void }) {
  const trips = useStore((s) => s.trips)
  const opens = useOffline((s) => s.opens)
  const [query, setQuery] = useState('')
  const { newTrip, openTrip, set } = useStore.getState()
  useEffect(() => () => set({ glance: null }), [set])
  const found = findTrips([...trips].sort((a, b) => b.updatedAt - a.updatedAt), query)
  return (
    <div className="trips">
      <div className="trips-new">
        <button className="btn primary" onClick={() => { newTrip(); onDone() }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          Nouvelle rando
        </button>
        <OpenTrek />
      </div>
      {trips.length > 0 && (
        <div className="trips-find">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.800 14.100a5.300 5.300 0 1 0 0-10.600 5.300 5.300 0 0 0 0 10.600zM12.700 12.700l4 4" /></svg>
          <input
            type="search" placeholder="Chercher une rando ou un lieu" aria-label="Chercher dans mes randos" autoComplete="off"
            value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('')
              else if (e.key === 'Enter' && query.trim() && found.length) { openTrip(found[0].trip.id); onDone() }
            }}
          />
        </div>
      )}
      {trips.length === 0 && <p className="quiet">Vos randos s'enregistrent toutes seules dans ce navigateur.</p>}
      {trips.length > 0 && !found.length && <p className="quiet" role="status">Aucune rando ne correspond à « {query.trim()} ».</p>}
      {found.length > 0 && <ul>{found.map((f) => <Row key={f.trip.id} trip={f.trip} through={f.through} onDone={onDone} />)}</ul>}
      {found.length > 0 && (
        <p className="hint">
          {canSave
            ? "Téléchargée, une rando s'ouvre sans réseau, avec son tracé, les refuges et le Plan IGN autour. L'IGN n'autorise pas à enregistrer la TOP 25."
            : "Pour télécharger une rando, l'application doit être ouverte à une adresse en https."}
          {opens === false && canSave && " Ce navigateur garde les cartes, mais pas l'application : sans réseau, son serveur doit tourner sur cet ordinateur."}
        </p>
      )}
      <p className="hint trips-about">
        <a href={REPO} target="_blank" rel="noopener">Code source</a>
        <a href={`${REPO}/issues`} target="_blank" rel="noopener">Contact</a>
        <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Sources des horaires</a>
      </p>
    </div>
  )
}

/** Une rando : son nom ouvre, les icônes agissent, et ce qui demande une réponse s'écrit dessous. */
function Row({ trip: t, through, onDone }: { trip: Trip; through?: string; onDone: () => void }) {
  const current = useStore((s) => s.trip.id === t.id)
  const glance = useStore((s) => s.glance === t.id)
  const saved = useOffline((s) => s.saved[t.id])
  const job = useOffline((s) => s.jobs[t.id])
  const error = useOffline((s) => s.errors[t.id])
  const [asking, setAsking] = useState<'delete' | 'saved' | null>(null)
  const { openTrip, duplicateTrip, deleteTrip, set } = useStore.getState()

  const kept = !!saved?.complete
  const fresh = kept && saved.route === routeOf(t)
  const halted = !job && (error ?? (saved && !kept ? 'Téléchargement interrompu.' : null))
  const save = () => void saveTrip(t)
  const facts = [
    t.startDate && shortDate(dayDate(t.startDate, 0)),
    nights(t.waypoints.slice(1).filter((w) => w.night).length),
    kept && (fresh ? 'hors ligne' : 'hors ligne, à mettre à jour'),
  ]
  const ask = (what: typeof asking) => setAsking(asking === what ? null : what)
  const download = fresh
    ? { title: 'Disponible hors ligne', path: 'm4 10.500 4 4 8-9', act: () => ask('saved') }
    : { title: kept ? 'Mettre à jour le téléchargement' : 'Télécharger pour ouvrir sans réseau', path: 'M10 3v9.500M6 8.800l4 4 4-4M3.500 16.500h13', act: save }

  return (
    <li
      aria-current={current || undefined} data-glance={glance || undefined}
      onMouseEnter={() => set({ glance: t.id })} onMouseLeave={() => set({ glance: null })}
    >
      <div className="trip-row">
        <button className="trip-open" onClick={() => { openTrip(t.id); onDone() }}>
          <b>{t.name || 'Sans nom'}</b>
          <small>{facts.filter(Boolean).join(', ')}</small>
          {through && <small>passe par {through}</small>}
        </button>
        <span className="trip-more">
          {canSave && t.waypoints.length > 1 && (
            <button
              onClick={download.act} disabled={!!job} data-kept={fresh || undefined} aria-expanded={fresh ? asking === 'saved' : undefined}
              title={download.title} aria-label={`${download.title} : ${t.name}`}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d={download.path} /></svg>
            </button>
          )}
          <button onClick={() => { duplicateTrip(t.id); onDone() }} title="Dupliquer" aria-label={`Dupliquer ${t.name}`}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.500 7.500h9v9h-9zM12.500 7.500v-4h-9v9h4" /></svg>
          </button>
          <button onClick={() => ask('delete')} aria-expanded={asking === 'delete'} title="Supprimer" aria-label={`Supprimer ${t.name}`}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.500 5.500h13M8 5.500V3.500h4v2M5 5.500l.8 11h8.400l.8-11M8.300 8.500v5M11.700 8.500v5" /></svg>
          </button>
        </span>
      </div>
      {asking === 'delete' && (
        <div className="trip-tools">
          <span>Supprimer cette rando ?</span>
          <button className="link danger" onClick={() => { deleteTrip(t.id); void removeSaved(t.id) }}>Oui</button>
          <button className="link" onClick={() => setAsking(null)}>Non</button>
        </div>
      )}
      {asking === 'saved' && fresh && (
        <div className="trip-tools">
          <span>{megabytes(saved.bytes)} dans ce navigateur</span>
          <button className="link" onClick={() => { void removeSaved(t.id); setAsking(null) }}>Retirer</button>
        </div>
      )}
      {job && (
        <div className="trip-tools">
          <progress value={job.total ? job.done : undefined} max={job.total || undefined} aria-label={`Téléchargement de ${t.name}`} />
          <span>{job.total ? `${Math.floor((100 * job.done) / job.total)} %, ${megabytes(job.bytes)}` : 'Calcul du tracé…'}</span>
          <button className="link" onClick={() => cancelSave(t.id)}>Annuler</button>
        </div>
      )}
      {halted && (
        <div className="trip-tools">
          <span className="warn">{halted}</span>
          <button className="link" onClick={save}>Reprendre</button>
        </div>
      )}
    </li>
  )
}
