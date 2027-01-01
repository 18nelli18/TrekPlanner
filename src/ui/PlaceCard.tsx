import { Fragment, useState, type ReactNode } from 'react'
import type { LngLat } from '../types'
import { useStore, type Pick, type ViewerItem } from '../store'
import { useItinerary } from '../useItinerary'
import { clock, km, metres } from '../lib/format'
import { elevations } from '../lib/routing'
import { label, toponym } from '../lib/names'
import { getRefuge, nightKindOf, refugeDetail, refugePhotos, type Refuge, type RefugeDetail } from '../lib/refuges'
import { getStop, linesAt, type Line, type Stop } from '../lib/stops'
import { photosNear, type Photo } from '../lib/commons'
import { streetNear } from '../lib/panoramax'
import { googlePlaceUrl, transitUrl } from '../lib/google'
import { withRest } from '../lib/itinerary'
import { Bivouac } from './Bivouac'
import { useAsync } from './useAsync'

const close = () => useStore.getState().set({ pick: null })
const act = (fn: () => void) => () => {
  fn()
  close()
}

export function PlaceCard({ pick }: { pick: Pick }) {
  switch (pick.kind) {
    case 'refuge': {
      const r = getRefuge(pick.id)
      return r ? <RefugeCard refuge={r} /> : null
    }
    case 'arret': {
      const s = getStop(pick.id)
      return s ? <StopCard stop={s} /> : null
    }
    case 'waypoint':
      return <WaypointCard id={pick.id} at={pick.at} />
    case 'route':
      return <RouteCard pick={pick} />
    default:
      return <PointCard at={pick.at} name={pick.name} />
  }
}

function Card({ title, sub, at, children, name, illustrated, bivouac = true }: {
  title: string; sub?: ReactNode; at: LngLat; children: ReactNode; name?: string; illustrated?: boolean; bivouac?: boolean
}) {
  return (
    <article className="card">
      <header>
        <h2>{title}</h2>
        <button className="close" onClick={close} aria-label="Fermer">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
        {sub && <p className="card-sub">{sub}</p>}
      </header>
      {children}
      {bivouac && <Bivouac at={at} />}
      <Views at={at} name={name} illustrated={illustrated} />
    </article>
  )
}

const LINKS = /(https?:\/\/[^\s<>()]+|[\w.+-]+@[\w-]+\.[\w.-]*\w|(?:\+33|0)\s?[1-9](?:[\s.-]?\d{2}){4}\b)/g

/** Rend cliquables sites, adresses mail et téléphones : c'est là qu'on réserve. */
function Linked({ text }: { text: string }) {
  return text.split(LINKS).map((part, i) => {
    if (i % 2 === 0) return part
    const href = part.startsWith('http') ? part : part.includes('@') ? `mailto:${part}` : `tel:${part.replace(/[\s.-]/g, '')}`
    const shown = part.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
    return <a key={i} href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener">{shown}</a>
  })
}

/** « Aller jusqu'ici » et « Passer par ici », communs à tous les lieux. */
function Reach({ at, name, main = true }: { at: LngLat; name?: string; main?: boolean }) {
  const n = useStore((s) => s.trip.waypoints.length)
  const { addPoint, insertPoint } = useStore.getState()
  if (n === 0)
    return <button className={main ? 'btn primary' : 'btn'} onClick={act(() => addPoint(at, { name }))}>Partir d'ici</button>
  return (
    <>
      <button className={main ? 'btn primary' : 'btn'} onClick={act(() => addPoint(at, { name }))}>Aller jusqu'ici</button>
      {n > 1 && <button className="btn" onClick={act(() => insertPoint(at, { name }))}>Passer par ici</button>}
    </>
  )
}

function useAltitude(at: LngLat) {
  return useAsync(() => elevations([at]).then((e) => e[0]), [at[0], at[1]])
}

function PointCard({ at, name }: { at: LngLat; name?: string }) {
  const alt = useAltitude(at)
  const found = useAsync(() => (name ? Promise.resolve(name) : toponym(at)), [at[0], at[1], name])
  return (
    <Card title={found || (found === undefined ? 'Recherche du nom…' : 'Point sur la carte')} at={at} name={found ?? undefined}
      sub={`${alt != null ? `${metres(alt)}, ` : ''}${at[1].toFixed(5)}, ${at[0].toFixed(5)}`}>
      <div className="actions"><Reach at={at} name={name} /></div>
    </Card>
  )
}

/** Photos de la fiche refuges.info ; liste vide si le lieu n'en vient pas. */
const useRefugePhotos = (id: number | null, name: string) =>
  useAsync(() => (id ? refugePhotos(id, name) : Promise.resolve([])), [id])

function RefugePhotos({ items }: { items: ViewerItem[] | null | undefined }) {
  const set = useStore((s) => s.set)
  if (!items?.length) return null
  return (
    <div className="strip large">
      {items.map((p, index) => (
        <button key={p.id} onClick={() => set({ viewer: { items, index } })} title={p.title}>
          <img src={p.small} alt={p.title} loading="lazy" />
        </button>
      ))}
    </div>
  )
}

function RefugeCard({ refuge: r }: { refuge: Refuge }) {
  const at: LngLat = [r.lng, r.lat]
  const detail = useAsync<RefugeDetail>(() => refugeDetail(r.id), [r.id])
  const shots = useRefugePhotos(r.id, r.name)
  const started = useStore((s) => s.trip.waypoints.length > 0)
  const { sleepAt } = useStore.getState()
  const sleeps = r.kind === 'garde' || r.kind === 'cabane' || r.kind === 'gite'
  const type = r.type.charAt(0).toUpperCase() + r.type.slice(1)
  return (
    <Card title={r.name} at={at} name={r.name} illustrated={!!shots?.length}
      sub={[type, r.alt && metres(r.alt), r.places && `${r.places} places`].filter(Boolean).join(', ')}>
      {r.state && <p className="warn">{r.state}</p>}
      <div className="actions">
        {started && sleeps && !r.closed && (
          <button className="btn primary" onClick={act(() => sleepAt(at, r.name, { place: r.name, kind: nightKindOf[r.kind], url: r.url }))}>
            Dormir ici
          </button>
        )}
        <Reach at={at} name={r.name} main={!(started && sleeps && !r.closed)} />
      </div>
      <RefugePhotos items={shots} />
      <div className="card-text">
        {detail === undefined && <p className="quiet">Lecture de la fiche…</p>}
        {detail === null && <p className="quiet">La fiche ne se charge pas. Elle reste lisible sur le site.</p>}
        {detail && (
          <>
            {detail.facts.length > 0 && <p>{detail.facts.join(', ')}.</p>}
            {detail.owner && <p><Linked text={detail.owner} /></p>}
            {detail.remark && <p><Linked text={detail.remark} /></p>}
            {detail.access && <p>Accès : <Linked text={detail.access} /></p>}
          </>
        )}
      </div>
      <p className="card-links"><a href={r.url} target="_blank" rel="noopener">Fiche et commentaires sur refuges.info</a></p>
    </Card>
  )
}

/** Lignes montrées par groupe tant que l'on n'a pas demandé toute la liste. */
const FEW = 5

/** Les lignes d'un arrêt, comme sur un panneau : le nom à gauche, les destinations en face. */
function LineTable({ list }: { list: Line[] }) {
  const [all, setAll] = useState(false)
  const groups = [...new Set(list.map((l) => l.group))].map((group) => ({ group, lines: list.filter((l) => l.group === group) }))
  // Une ou deux lignes de plus tiennent mieux qu'un bouton pour les montrer.
  const cut = (n: number) => (all || n <= FEW + 1 ? n : FEW)
  const hidden = groups.reduce((n, g) => n + g.lines.length - cut(g.lines.length), 0)
  return (
    <div className="lines">
      {groups.map(({ group, lines }) => (
        <section key={group} aria-label={group}>
          {groups.length > 1 && <h3>{group}</h3>}
          <ul>
            {lines.slice(0, cut(lines.length)).map((l) => <li key={l.name}><b>{l.name}</b><span>{l.ends.map((to, i) => <Fragment key={to}>{i > 0 && ' '}<span className={to.length < 28 ? 'whole' : undefined}>{to}{i < l.ends.length - 1 && ','}</span></Fragment>)}</span></li>)}
          </ul>
        </section>
      ))}
      {hidden > 0 && <button className="link" onClick={() => setAll(true)}>Voir les {hidden} autres lignes</button>}
    </div>
  )
}

function StopCard({ stop: s }: { stop: Stop }) {
  const at: LngLat = [s.lng, s.lat]
  const lines = useAsync(() => (s.kind === 'cable' ? Promise.resolve(null) : linesAt(s)), [s.id])
  return (
    <Card title={s.name} at={at} name={s.name} bivouac={false} sub={[s.type, s.network].filter(Boolean).join(', ')}>
      <div className="actions"><Reach at={at} name={s.name} /></div>
      {s.kind !== 'cable' && (
        <div className="card-text">
          {lines === undefined && <p className="quiet">Recherche des lignes…</p>}
          {lines === null && <p className="quiet">Les lignes ne se chargent pas pour le moment.</p>}
          {lines?.list.length === 0 && <p className="quiet">Aucune ligne connue à cet arrêt.</p>}
          {!!lines?.list.length && <LineTable list={lines.list} />}
          {!!lines?.list.length && lines.from === 'horaires' && (
            <p className="hint">Prochains passages, par <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a></p>
          )}
        </div>
      )}
      <p className="card-links"><a href={transitUrl(at)} target="_blank" rel="noopener">Horaires et trajet sur Google Maps</a></p>
    </Card>
  )
}

function RouteCard({ pick }: { pick: Extract<Pick, { kind: 'route' }> }) {
  const day = useItinerary().days[pick.day]
  const rest = useStore((s) => s.trip.pace.rest)
  const name = useAsync(() => toponym(pick.at), [pick.at[0], pick.at[1]])
  const { insertPoint, addPoint } = useStore.getState()
  if (!day || pick.i >= day.d.length) return null
  return (
    <Card title={name || 'Sur le tracé'} at={pick.at} name={name ?? undefined}
      sub={`Jour ${day.index + 1}, km ${km(day.d[pick.i]).replace(/\s*km$/, '')}, ${metres(day.ele[pick.i])}, vers ${clock(day.departure + withRest(day.t[pick.i], rest))}`}>
      <div className="actions">
        <button className="btn primary" onClick={act(() => insertPoint(pick.at, { night: { place: '', kind: null, booked: false, notes: '' } }, pick.leg))}>
          Terminer la journée ici
        </button>
        <button className="btn" onClick={act(() => insertPoint(pick.at, {}, pick.leg))}>Ajouter un point</button>
        <button className="btn" onClick={act(() => addPoint(pick.at))}>Revenir ici</button>
      </div>
    </Card>
  )
}

function WaypointCard({ id, at }: { id: string; at: LngLat }) {
  const w = useStore((s) => s.trip.waypoints.find((x) => x.id === id))
  const index = useStore((s) => s.trip.waypoints.findIndex((x) => x.id === id))
  const count = useStore((s) => s.trip.waypoints.length)
  const { editPoint, removePoint, setNight, addPoint } = useStore.getState()
  const alt = useAltitude(at)
  // Étape posée sur un refuge : on garde ses photos sous la main.
  const refuge = Number(/\/point\/(\d+)/.exec(w?.night?.url ?? '')?.[1]) || null
  const shots = useRefugePhotos(refuge, w ? label(w) : '')
  if (!w) return null
  const last = index === count - 1
  return (
    <Card title={label(w)} at={at} name={label(w)} sub={alt != null ? metres(alt) : undefined} illustrated={!!shots?.length}>
      <label className="field">
        Nom du point
        <input id="nom-point" value={w.name ?? ''} placeholder={w.autoName ?? 'Sans nom'}
          onChange={(e) => editPoint(id, { name: e.target.value || undefined, via: undefined }, `nom-${id}`)} />
      </label>
      <div className="actions">
        {index > 0 && !w.night && (
          <button className="btn primary" onClick={act(() => setNight(id, {}))}>Terminer la journée ici</button>
        )}
        {w.night && index > 0 && !last && <button className="btn" onClick={act(() => setNight(id, null))}>Ne plus s'arrêter ici</button>}
        {!last && count > 2 && (
          <button className="btn" onClick={act(() => addPoint([w.lng, w.lat], { name: label(w) }))}>
            {index === 0 ? 'Boucler au départ' : 'Revenir ici'}
          </button>
        )}
        <button className="btn danger" onClick={() => removePoint(id)}>Supprimer</button>
      </div>
      <RefugePhotos items={shots} />
    </Card>
  )
}

/** Street View et photos autour du lieu. */
function Views({ at, name, illustrated }: { at: LngLat; name?: string; illustrated?: boolean }) {
  const set = useStore((s) => s.set)
  const street = useAsync(() => streetNear(at), [at[0], at[1]])
  const photos = useAsync(() => photosNear(at), [at[0], at[1]])
  const items: Photo[] = [...(street?.slice(0, 1) ?? []), ...(photos?.slice(0, 11) ?? [])]
  const busy = street === undefined || photos === undefined
  return (
    <section className="views">
      {items.length > 0 ? (
        <div className="strip">
          {items.map((p, index) => (
            <button key={p.id} onClick={() => set({ viewer: { items, index } })} title={p.title}>
              <img src={p.thumb} alt={p.title} loading="lazy" />
            </button>
          ))}
        </div>
      ) : illustrated ? null : (
        <p className="quiet">{busy ? 'Recherche de photos…' : 'Aucune photo libre à moins de 500 m.'}</p>
      )}
      <p className="card-links">
        <button className="link" onClick={() => set({ street: { at, name } })}>Street View</button>
        <a href={googlePlaceUrl(at, name)} target="_blank" rel="noopener">Photos sur Google Maps</a>
      </p>
    </section>
  )
}

