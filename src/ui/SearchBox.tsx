import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Place } from '../lib/names'
import { usePlaces } from './usePlaces'

export function SearchBox() {
  const [text, setText] = useState('')
  const { places: results, failed, clear } = usePlaces(text)
  const [index, setIndex] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => setIndex(0), [results])

  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) clear()
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const go = (p: Place) => {
    setText('')
    clear()
    const s = useStore.getState()
    s.focusOn([[p.lng, p.lat]])
    s.set({ pick: { kind: 'point', at: [p.lng, p.lat], name: p.name } })
  }

  return (
    <div className="search" ref={box}>
      <input
        id="recherche" type="search" placeholder="Chercher un lieu, un col, un refuge" value={text} autoComplete="off"
        role="combobox" aria-expanded={!!results} aria-controls="recherche-liste" aria-label="Chercher un lieu"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (!results?.length) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
          } else if (e.key === 'Enter') go(results[index])
          else if (e.key === 'Escape') clear()
        }}
      />
      {(results || failed) && (
        <ul id="recherche-liste" role="listbox" className="menu">
          {failed && <li className="menu-note">La recherche IGN ne répond pas. Réessayez dans un instant.</li>}
          {results?.length === 0 && <li className="menu-note">Aucun lieu trouvé. Essayez le nom de la commune.</li>}
          {results?.map((p, i) => (
            <li key={`${p.lng},${p.lat},${p.name}`} role="option" aria-selected={i === index}>
              <button onClick={() => go(p)} onPointerEnter={() => setIndex(i)}>
                <span>{p.name}</span>
                <small>{p.detail}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
