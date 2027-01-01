import { useStore } from '../store'

/** Échange le départ et l'arrivée. ⌘Z revient en arrière. */
export function Reverse({ text }: { text?: string }) {
  const { reverse } = useStore.getState()
  const label = "Inverser le départ et l'arrivée"
  return (
    <button className={text ? 'link reverse' : 'btn reverse icon'} onClick={reverse} title={label} aria-label={text ? undefined : label}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 16V4.500M2.800 7.700 6 4.500l3.200 3.200M14 4v11.500M10.800 12.300l3.200 3.200 3.200-3.200" /></svg>
      {text}
    </button>
  )
}
