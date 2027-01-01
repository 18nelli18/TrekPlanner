import { useEffect, useState } from 'react'
import type { Meals as Plan } from '../types'
import { useStore } from '../store'
import type { Day } from '../lib/itinerary'

const MEALS: { id: keyof Plan; label: string; full: string; hint: string }[] = [
  { id: 'breakfast', label: 'Petit déj', full: 'Petit déjeuner', hint: 'Porridge, café…' },
  { id: 'dinner', label: 'Soir', full: 'Repas du soir', hint: 'Au refuge, semoule…' },
]

/** Les repas du jour. Repliée, la journée ne montre que ceux qui sont notés ; cliquer dessus l'ouvre au bon champ. */
export function Meals({ day, open, onOpen }: { day: Day; open: boolean; onOpen: () => void }) {
  const { editPoint } = useStore.getState()
  const [wanted, setWanted] = useState<keyof Plan | null>(null)
  useEffect(() => {
    if (!open) setWanted(null)
  }, [open])
  const { id, meals } = day.start
  const noted = MEALS.filter((m) => meals?.[m.id]?.trim())
  const edit = (meal: keyof Plan) => {
    setWanted(meal)
    onOpen()
  }

  return (
    <section className="meals" aria-label={`Repas du jour ${day.index + 1}`}>
      <span className="meals-name">Repas</span>
      <div>
        {open && MEALS.map((m) => (
          <label key={m.id} className="meal">
            <span>{m.label}</span>
            <span className="grow" data-text={meals?.[m.id] || m.hint}>
              <textarea
                id={`${m.id}-${day.index}`} rows={1} aria-label={`${m.full} du jour ${day.index + 1}`} placeholder={m.hint}
                autoFocus={wanted === m.id} value={meals?.[m.id] ?? ''}
                onChange={(e) => editPoint(id, { meals: { ...meals, [m.id]: e.target.value } }, `${id}-${m.id}`)}
              />
            </span>
          </label>
        ))}
        {!open && noted.map((m) => (
          <button key={m.id} className="meal" onClick={() => edit(m.id)}>
            <span>{m.label}</span>
            <span className="meal-text">{meals![m.id]!.trim()}</span>
          </button>
        ))}
        {!open && !noted.length && <button className="meals-add" onClick={() => edit('breakfast')}>Petit déj et repas du soir</button>}
      </div>
    </section>
  )
}
