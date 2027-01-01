import type { LngLat } from '../types'
import { bivouacAt, type Answer } from '../lib/bivouac'
import { CHECKED } from '../lib/bivouac-regles'
import { useAsync } from './useAsync'

const TITLES: Record<Answer['status'], string> = {
  interdit: 'Bivouac interdit',
  lieux: 'Bivouac interdit hors aires prévues',
  conditions: 'Bivouac autorisé sous conditions',
  verifier: 'Bivouac à vérifier',
  libre: 'Bivouac : aucune zone protégée connue',
  etranger: 'Bivouac : règle inconnue',
}

/** Le même signe dans la légende du calque, sur la carte et dans les fiches : le motif compte autant que la couleur. */
export function BivouacMark({ status }: { status: Answer['status'] }) {
  const look = status === 'lieux' ? 'interdit' : status === 'etranger' ? 'libre' : status
  return (
    <svg className={`biv-mark ${look}`} viewBox="0 0 16 16" aria-hidden="true">
      {look === 'interdit' && <path d="M1.500 8 8 1.500M1.500 14.500l13-13M8 14.500 14.500 8" />}
      <rect x="1" y="1" width="14" height="14" rx="2" />
    </svg>
  )
}

/** A-t-on le droit de bivouaquer ici ? Avec `alert`, ne s'affiche que si c'est non. */
export function Bivouac({ at, alert }: { at: LngLat; alert?: boolean }) {
  const rules = useAsync(() => bivouacAt(at), [at[0], at[1]])
  if (alert) {
    const no = rules?.find((r) => r.status === 'interdit' || r.status === 'lieux')
    return no ? <p className="night-notes warn">{TITLES[no.status]} ({no.place}).</p> : null
  }
  return (
    <section className="bivouac">
      {rules === undefined && <p className="quiet">Recherche de la règle du bivouac…</p>}
      {rules === null && <p className="quiet">La règle du bivouac ne se charge pas pour le moment.</p>}
      {rules?.map((r) => (
        <div key={r.place}>
          <h3><BivouacMark status={r.status} />{TITLES[r.status]}</h3>
          <p className="quiet">{r.place}</p>
          <p>{r.text}</p>
          {r.link && (
            <p className="card-links">
              <a href={r.link} target="_blank" rel="noopener">{r.own ? 'Vérifier la règle' : r.link.includes('legifrance') ? 'Ce que dit la loi' : 'Où se renseigner'}</a>
              {r.own && <small>Relevée en {CHECKED}</small>}
            </p>
          )}
        </div>
      ))}
    </section>
  )
}
