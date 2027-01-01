import { useEffect, useRef, useState } from 'react'
import { useStore, type ViewerItem } from '../store'
import { creditOf } from '../lib/commons'

/** Auteur et licence, demandés à Wikimedia Commons pour la photo ouverte et ses voisines. */
function useCredit(items: ViewerItem[], index: number): string {
  const item = items[index] as ViewerItem | undefined
  const [found, setFound] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => {
    if (!item?.page || item.credit) return
    let live = true
    const show = (text: string) => live && setFound({ id: item.id, text })
    const near = items.slice(Math.max(0, index - 10), index + 40).flatMap((i) => i.page ?? [])
    creditOf(item.page, near).then(show, () => show('Wikimedia Commons'))
    return () => {
      live = false
    }
  }, [items, index, item])
  return item?.credit || (found?.id === item?.id && found?.text) || 'Auteur et licence en cours de chargement…'
}

const NONE: ViewerItem[] = []

export function Viewer() {
  const viewer = useStore((s) => s.viewer)
  const set = useStore((s) => s.set)
  const closeRef = useRef<HTMLButtonElement>(null)
  const step = (n: number) => {
    const v = useStore.getState().viewer
    if (v) set({ viewer: { ...v, index: (v.index + n + v.items.length) % v.items.length } })
  }
  const open = !!viewer
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') step(1)
      if (e.key === 'ArrowLeft') step(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const credit = useCredit(viewer?.items ?? NONE, viewer?.index ?? 0)
  if (!viewer) return null
  const item = viewer.items[viewer.index]
  return (
    <div className="viewer" role="dialog" aria-label={item.title}>
      {item.frame ? (
        <iframe key={item.id} className="viewer-frame" src={item.frame} title={item.title} allow="fullscreen" />
      ) : (
        <img key={item.id} src={item.image} alt={item.title}
          onError={(e) => item.original && e.currentTarget.src !== item.original && (e.currentTarget.src = item.original)}
          style={item.small ? { background: `url(${item.small}) center / contain no-repeat` } : undefined} />
      )}
      <footer>
        <div>
          <b>{item.title}</b>
          <small>
            {credit}{' '}
            <a href={item.link} target="_blank" rel="noopener">Source</a>
          </small>
        </div>
        {viewer.items.length > 1 && (
          <div className="pair">
            <button className="btn" onClick={() => step(-1)}>Précédente</button>
            <button className="btn" onClick={() => step(1)}>Suivante</button>
          </div>
        )}
      </footer>
      <button ref={closeRef} className="close viewer-close" onClick={() => set({ viewer: null })} aria-label="Fermer" title="Fermer">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
      </button>
    </div>
  )
}
