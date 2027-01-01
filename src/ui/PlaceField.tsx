import { useState } from 'react'
import { travelPlaces, type Place } from '../lib/names'
import { usePlaces } from './usePlaces'

/** Champ de lieu avec propositions. Un texte libre est gardé tel quel. */
export function PlaceField({ id, label, value, placeholder, hint, onText, onPlace }: {
  id: string; label: string; value: string; placeholder: string; hint?: string; onText: (text: string) => void; onPlace: (p: Place) => void
}) {
  // On ne cherche que ce qui vient d'être tapé, pas un lieu déjà choisi.
  const [typed, setTyped] = useState('')
  const [index, setIndex] = useState(0)
  const { places, failed, clear } = usePlaces(typed)
  const shown = typed && places ? travelPlaces(places).slice(0, 6) : null

  const close = () => {
    setTyped('')
    clear()
  }
  const choose = (p: Place) => {
    onPlace(p)
    close()
  }
  return (
    <div className="place-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input
          id={id} value={value} placeholder={placeholder} autoComplete="off"
          role="combobox" aria-expanded={!!shown} aria-controls={`${id}-liste`}
          onChange={(e) => {
            onText(e.target.value)
            setTyped(e.target.value)
            setIndex(0)
          }}
          onBlur={close}
          onKeyDown={(e) => {
            if (!shown?.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length)
            } else if (e.key === 'Enter') choose(shown[Math.min(index, shown.length - 1)])
            else if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }}
        />
        {typed && (shown || failed) && (
          <ul id={`${id}-liste`} role="listbox" className="menu" onPointerDown={(e) => e.preventDefault()}>
            {failed && <li className="menu-note">La recherche IGN ne répond pas. Le nom tapé est gardé.</li>}
            {shown?.length === 0 && <li className="menu-note">Aucun lieu de ce nom en France. Le texte est gardé.</li>}
            {shown?.map((p, i) => (
              <li key={`${p.lng},${p.lat},${p.name}`} role="option" aria-selected={i === index}>
                <button tabIndex={-1} onClick={() => choose(p)} onPointerEnter={() => setIndex(i)}>
                  <span>{p.name}</span>
                  <small>{p.detail}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {hint && <p className="hint">{hint}</p>}
      </div>
    </div>
  )
}
