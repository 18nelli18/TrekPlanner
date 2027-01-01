import type { Pace, Preference } from '../types'
import { useStore } from '../store'

const PRESETS: { label: string; pace: Omit<Pace, 'rest'> }[] = [
  { label: 'Tranquille', pace: { flat: 3.5, up: 250, down: 400 } },
  { label: 'Régulière', pace: { flat: 4, up: 300, down: 500 } },
  { label: 'Rapide', pace: { flat: 5, up: 450, down: 700 } },
]

const FIELDS: { id: keyof Pace; label: string; unit: string; min: number; max: number; step: number }[] = [
  { id: 'flat', label: 'À plat', unit: 'km/h', min: 2, max: 8, step: 0.5 },
  { id: 'up', label: 'En montée', unit: 'm/h', min: 100, max: 1000, step: 50 },
  { id: 'down', label: 'En descente', unit: 'm/h', min: 200, max: 1500, step: 50 },
  { id: 'rest', label: 'Pauses', unit: 'min par heure', min: 0, max: 30, step: 5 },
]

const nf = new Intl.NumberFormat('fr-FR')

export function PaceEditor() {
  const pace = useStore((s) => s.trip.pace)
  const preference = useStore((s) => s.trip.preference)
  const update = useStore((s) => s.update)
  const setPace = (patch: Partial<Pace>, tag?: string) => update((t) => ({ ...t, pace: { ...t.pace, ...patch } }), tag)
  const setPreference = (p: Preference) => update((t) => ({ ...t, preference: p }))
  const preset = PRESETS.find((p) => p.pace.flat === pace.flat && p.pace.up === pace.up && p.pace.down === pace.down)

  return (
    <details className="pace">
      <summary>
        <span>Allure : {nf.format(pace.flat)} km/h, montée {pace.up} m/h</span>
        <em>Régler</em>
      </summary>
      <div className="segmented" role="radiogroup" aria-label="Allure">
        {PRESETS.map((p) => (
          <button key={p.label} role="radio" aria-checked={p === preset} onClick={() => setPace(p.pace)}>{p.label}</button>
        ))}
      </div>
      {FIELDS.map((f) => (
        <label key={f.id} className="slider">
          <span>{f.label}</span>
          <input id={`allure-${f.id}`} type="range" min={f.min} max={f.max} step={f.step} value={pace[f.id]}
            onChange={(e) => setPace({ [f.id]: Number(e.target.value) }, `allure-${f.id}`)} />
          <output>{nf.format(pace[f.id])} {f.unit}</output>
        </label>
      ))}
      <p className="hint">Durées calculées comme sur les poteaux alpins (DIN 33466). Les pauses décalent l'heure d'arrivée.</p>
      <fieldset>
        <legend>Entre deux points, suivre</legend>
        <label><input type="radio" name="suivre" checked={preference === 'balise'} onChange={() => setPreference('balise')} /> les sentiers balisés (GR, PR)</label>
        <label><input type="radio" name="suivre" checked={preference === 'court'} onChange={() => setPreference('court')} /> le chemin le plus court</label>
      </fieldset>
    </details>
  )
}
