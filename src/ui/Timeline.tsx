import type { TravelMode, TravelStep } from '../types'
import { duration } from '../lib/format'
import { hopName, MODES, timeline, type Row } from '../lib/travel'
import { TravelIcon } from './TravelIcon'

/** Trait entre deux lieux : plein en véhicule, pointillé à pied ou en attente. */
const trace = (r: Row | undefined) => (!r || r.kind === 'stop' ? null : r.kind === 'step' && r.step.mode !== 'pied' ? 'ride' : 'walk')

interface Props {
  steps: TravelStep[]
  editing: string | null
  onOpen: (id: string | null) => void
  onEdit: (id: string, patch: Partial<TravelStep>) => void
  onRemove: (id: string) => void
}

/** Le trajet choisi, de haut en bas. Cliquer sur un tronçon l'ouvre pour le corriger. */
export function Timeline({ steps, editing, onOpen, onEdit, onRemove }: Props) {
  const rows = timeline(steps)
  return (
    <ol className="timeline">
      {rows.map((r, i) => {
        if (r.kind === 'stop') {
          const [up, down] = [trace(rows[i - 1]), trace(rows[i + 1])]
          const wait = r.arrival && r.departure && r.arrival !== r.departure
          return (
            <li key={i} className={wait ? 'stop wait' : 'stop'}>
              <time>{r.arrival || r.departure || '--:--'}{wait && <><br />{r.departure}</>}</time>
              <span className="rail">{up && <i className={`up ${up}`} />}{down && <i className={`down ${down}`} />}<b /></span>
              <span className="stop-text"><b>{r.name || 'Lieu à compléter'}</b>{wait && <small>Changement sur place</small>}</span>
            </li>
          )
        }
        if (r.kind === 'change')
          return (
            <li key={i} className="hop">
              <span className="rail"><i className="walk" /></span>
              <span className="quiet">Changement{r.minutes !== null && `, ${duration(r.minutes / 60)}`}</span>
            </li>
          )
        const { step } = r
        if (editing === step.id)
          return (
            <li key={step.id} className="hop editing">
              <span className="rail"><i className={trace(r)!} /></span>
              <StepForm step={step} onEdit={(patch) => onEdit(step.id, patch)} onRemove={() => onRemove(step.id)} onDone={() => onOpen(null)} />
            </li>
          )
        return (
          <li key={step.id} className="hop">
            <span className="rail"><i className={trace(r)!} /><TravelIcon mode={step.mode} /></span>
            <button onClick={() => onOpen(step.id)}>
              <span>
                <b>{hopName(step)}</b>
                <small>{r.minutes === null ? 'Heures à compléter' : duration(r.minutes / 60)}</small>
              </span>
              <span className="link">Modifier</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function StepForm({ step: s, onEdit, onRemove, onDone }: {
  step: TravelStep; onEdit: (patch: Partial<TravelStep>) => void; onRemove: () => void; onDone: () => void
}) {
  return (
    <form className="step-form" onSubmit={(e) => { e.preventDefault(); onDone() }}>
      <label>
        Moyen
        <select id="etape-moyen" autoFocus value={s.mode} onChange={(e) => onEdit({ mode: e.target.value as TravelMode })}>
          {Object.entries(MODES).map(([mode, m]) => <option key={mode} value={mode}>{m.label}</option>)}
        </select>
      </label>
      <label>
        Détails
        <input id="etape-detail" placeholder={MODES[s.mode].hint} value={s.detail} onChange={(e) => onEdit({ detail: e.target.value })} />
      </label>
      <label>
        Départ
        <input id="etape-depart" type="time" value={s.departure} onChange={(e) => onEdit({ departure: e.target.value })} />
      </label>
      <label>
        De
        <input id="etape-de" value={s.from} onChange={(e) => onEdit({ from: e.target.value })} />
      </label>
      <label>
        Arrivée
        <input id="etape-arrivee" type="time" value={s.arrival} onChange={(e) => onEdit({ arrival: e.target.value })} />
      </label>
      <label>
        Vers
        <input id="etape-vers" value={s.to} onChange={(e) => onEdit({ to: e.target.value })} />
      </label>
      <div>
        <button className="btn primary">Terminé</button>
        <button type="button" className="link danger" onClick={onRemove}>Supprimer l'étape</button>
      </div>
    </form>
  )
}
