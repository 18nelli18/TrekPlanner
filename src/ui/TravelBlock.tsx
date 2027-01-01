import type { Side } from '../types'
import { useStore } from '../store'
import { clock, dayDate, shortDate } from '../lib/format'
import type { Day } from '../lib/itinerary'
import { summary, travelState } from '../lib/travel'

/** Le trajet dans la feuille de route : un résumé. Tout se règle dans la fenêtre à côté. */
export function TravelBlock({ side, days }: { side: Side; days: Day[] }) {
  const trip = useStore((s) => s.trip)
  const open = useStore((s) => s.voyage === side)
  const { set } = useStore.getState()
  const { travel, steps, date, walk, problem, moved } = travelState(trip, days, side)
  const out = side === 'out'
  const last = steps.at(-1)
  return (
    <button className={open ? 'day travel open' : 'day travel'} aria-expanded={open} onClick={() => set({ voyage: open ? null : side, pick: null, street: null })}>
      <span className="travel-head">
        <b>{out ? 'Aller' : 'Retour'}</b>
        {date && <span className="day-date">{shortDate(dayDate(date, 0))}</span>}
        {travel?.booked && <span className="booked">Billets pris</span>}
        <span className="link">{last ? 'Modifier' : 'Prévoir le trajet'}</span>
      </span>
      {last && (
        <>
          <span className="travel-line"><time>{steps[0].departure}</time><b>{steps[0].from}</b></span>
          <span className="travel-line"><time>{last.arrival}</time><b>{last.to}</b></span>
          <span className="travel-by">{summary(steps)}</span>
        </>
      )}
      {problem && (
        <span className="warn">
          {problem === 'nuit' ? "N'arrive que le lendemain du jour 1" : problem === 'tard' ? `Arrive après le départ à pied, prévu à ${clock(walk)}` : `Part avant l'arrivée à pied, prévue vers ${clock(walk)}`}
        </span>
      )}
      {moved && <span className="warn">{out ? 'Le départ' : "L'arrivée"} de la rando a changé depuis</span>}
      {travel?.notes && <span className="travel-by notes">{travel.notes}</span>}
    </button>
  )
}
