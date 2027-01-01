import type { CSSProperties } from 'react'
import { useStore } from '../store'
import { seekFlight, toggleFlight, useFlight } from '../map/useFlight'
import { moment } from '../lib/flight'
import { km, metres } from '../lib/format'

const SPEEDS = [1, 2, 4]

/** Commandes du survol en 3D, en bas de la carte. */
export function FlightBar() {
  const { path, at, playing, waiting, speed } = useFlight()
  if (!path) return null
  const { day, i } = moment(path, at)
  const done = at >= path.total
  const close = () => useStore.getState().set({ flight: false })
  // Une bande par jour, aux couleurs du tracé.
  const bands = path.days.map(({ day, from }) => `${day.color} ${(100 * from) / path.total}% ${(100 * (from + day.distance)) / path.total}%`).join(', ')
  const name = playing ? 'Mettre en pause' : done ? 'Revoir depuis le départ' : 'Reprendre'
  return (
    <section className="vol" aria-label="Survol du tracé en 3D">
      <button className="btn primary icon" onClick={toggleFlight} aria-label={name} title={name}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path className={playing || !done ? 'plein' : undefined} d={playing ? 'M6 4h2.500v12H6zM11.500 4H14v12h-2.500z' : done ? 'M4.500 10a5.500 5.500 0 1 0 1.800-4.100M6 2.500v3.700h3.700' : 'M6.500 4v12l9-6z'} />
        </svg>
      </button>
      <p className="vol-ou">
        {waiting ? 'Chargement du relief…' : <><b>Jour {day.index + 1}</b> km {km(day.d[i]).replace(/\s*km$/, '')}, {metres(day.ele[i])}</>}
      </p>
      <input
        type="range" min={0} max={path.total} step={path.total / 1000} value={at} aria-label="Avancement" aria-valuetext={`Jour ${day.index + 1}, ${km(day.d[i])}`}
        style={{ '--jours': `linear-gradient(to right, ${bands})` } as CSSProperties}
        onChange={(e) => seekFlight(Number(e.target.value))}
      />
      <button className="btn vol-vitesse" title="Vitesse" aria-label={`Vitesse : ${speed}`} onClick={() => useFlight.setState({ speed: SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] })}>
        ×{speed}
      </button>
      <button className="close" onClick={close} aria-label="Quitter la 3D" title="Quitter la 3D">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /></svg>
      </button>
    </section>
  )
}
