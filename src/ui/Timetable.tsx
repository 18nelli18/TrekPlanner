import { useEffect, useRef, useState } from 'react'
import { dayDate, duration, shortDate } from '../lib/format'
import { transitUrl } from '../lib/google'
import { hopName, lasting, minutesBetween } from '../lib/travel'
import { searchJourneys, similarDay, type Journey, type Page, type Search } from '../lib/transit'
import { TravelIcon } from './TravelIcon'

const shown = (date: string) => shortDate(dayDate(date, 0))

/** Horaires de train et de bus entre deux lieux ; en choisir un remplit le trajet. */
export function Timetable({ from, to, names, vague, date, after: first, onChoose }: Omit<Search, 'date'> & {
  date: string | null; onChoose: (j: Journey, date: string) => void
}) {
  const [after, setAfter] = useState(first)
  const [query, setQuery] = useState({ after: first })
  const [list, setList] = useState<Journey[]>([])
  const [state, setState] = useState<{ status: 'loading' | 'more' | 'ready' | 'failed'; date?: string; next?: Page; fresh?: number }>({ status: 'loading' })
  const asked = useRef<object | null>(null)
  const turn = useRef(0)
  const rows = useRef<HTMLUListElement>(null)

  const load = (page?: Page) => {
    const mine = ++turn.current
    const old = page ? list : []
    setList(old)
    setState((s) => (page ? { ...s, status: 'more' } : { status: 'loading' }))
    searchJourneys({ from, to, names, vague, date: date ?? similarDay(null), after: query.after }, page).then(
      (r) => {
        if (mine !== turn.current) return
        const added = r.journeys.filter((j) => !old.some((o) => o.id === j.id))
        setList([...old, ...added])
        setState({ status: 'ready', date: r.date, next: r.next, fresh: page && added.length ? old.length : undefined })
      },
      () => mine === turn.current && setState((s) => ({ ...s, status: 'failed' })),
    )
  }

  useEffect(() => {
    setList([])
    setState({ status: 'loading' })
    // Un clic part tout de suite ; une date en cours de frappe attend d'être finie.
    const pause = asked.current === query ? 700 : 0
    const timer = setTimeout(() => {
      asked.current = query
      load()
    }, pause)
    return () => {
      turn.current++
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from.join(), to.join(), date, query])

  // La suite s'ajoute sous le bord de la fenêtre : on l'amène sous les yeux.
  useEffect(() => {
    const row = state.fresh === undefined ? null : rows.current?.children[state.fresh]?.querySelector('button')
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'center' })
  }, [state.fresh])

  const google = <a href={transitUrl(to, from)} target="_blank" rel="noopener">Voir sur Google Maps</a>
  const loading = state.status === 'loading'
  return (
    <div className="timetable">
      <form onSubmit={(e) => { e.preventDefault(); setQuery({ after }) }}>
        <label htmlFor="horaires-apres">Partir après</label>
        <input id="horaires-apres" type="time" value={after} onChange={(e) => e.target.value && setAfter(e.target.value)} />
        <button className="btn" disabled={loading}>Chercher</button>
      </form>
      {!loading && state.date && state.date !== date && (
        <p className="quiet">
          {date
            ? `Les horaires du ${shown(date)} ne sont pas encore publiés. Voici ceux du ${shown(state.date)}, pour se faire une idée.`
            : `Sans date de départ, voici les horaires du ${shown(state.date)}, pour se faire une idée.`}
        </p>
      )}
      {list.length > 0 && (
        <ul ref={rows}>
          {list.map((j) => (
            <li key={j.id}>
              <button onClick={() => onChoose(j, state.date!)}>
                <b>{j.steps[0].departure} – {j.steps.at(-1)!.arrival}</b>
                <span className="quiet">{lasting(j.steps)}</span>
                <span className="hops">
                  {j.steps.map((s, i) => (
                    <span key={i}><TravelIcon mode={s.mode} />{s.mode === 'pied' ? duration(minutesBetween(s.departure, s.arrival)! / 60) : s.detail || hopName(s)}</span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(loading || state.status === 'more') && <p className="quiet" role="status">{loading ? 'Recherche des horaires…' : 'Recherche des départs suivants…'}</p>}
      {state.status === 'failed' && <p>Les horaires ne répondent pas. Réessayez dans un instant. {google}</p>}
      {state.status === 'ready' && !list.length && <p>Aucun train ni bus trouvé jusqu'à {names[1]} ce jour-là après {query.after}. {google}</p>}
      {(state.status === 'ready' || state.status === 'failed') && list.length > 0 && (
        <p className="timetable-foot">
          {state.next
            ? <button className="link" onClick={() => load(state.next)}>Voir plus tard</button>
            : <span>Pas d'autre départ ce jour-là.</span>}
          <span>Horaires réunis par <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a></span>
        </p>
      )}
    </div>
  )
}
