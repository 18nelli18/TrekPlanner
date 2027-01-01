import { useStore } from '../store'

export function Toolbar() {
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const { undo, redo } = useStore.getState()

  return (
    <div className="toolbar" role="toolbar" aria-label="Tracé">
      <div className="pair">
        <button className="btn icon" onClick={undo} disabled={!canUndo} aria-label="Annuler" title="Annuler (⌘Z)">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.500 4 3.500 8l4 4M4 8h8a4.500 4.500 0 0 1 0 9H8" /></svg>
        </button>
        <button className="btn icon" onClick={redo} disabled={!canRedo} aria-label="Rétablir" title="Rétablir (⇧⌘Z)">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.500 4 4 4-4 4M16 8H8a4.500 4.500 0 0 0 0 9h4" /></svg>
        </button>
      </div>
    </div>
  )
}
