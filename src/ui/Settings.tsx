import { useStore } from '../store'
import { useMenu } from './useMenu'

/** Transitous demande un code public et un moyen de contact sur le site. */
const REPO = 'https://github.com/18nelli18/TrekPlanner'
const LINKS = [
  ['Code source', REPO],
  ['Contact', `${REPO}/issues`],
  ['Sources des horaires', 'https://transitous.org/sources/'],
]

/** Icône engrenage : revoir la visite, et tout ce qui concerne le site lui-même. */
export function Settings() {
  const { box, open, setOpen } = useMenu()
  return (
    <div className="share" ref={box}>
      <button className="theme" aria-expanded={open} aria-label="Aide et informations" title="Aide et informations" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.55 4.18L8.68 2.11L11.32 2.11L11.45 4.18L13.09 4.86L14.65 3.49L16.51 5.35L15.14 6.91L15.82 8.55L17.89 8.68L17.89 11.32L15.82 11.45L15.14 13.09L16.51 14.65L14.65 16.51L13.09 15.14L11.45 15.82L11.32 17.89L8.68 17.89L8.55 15.82L6.91 15.14L5.35 16.51L3.49 14.65L4.86 13.09L4.18 11.45L2.11 11.32L2.11 8.68L4.18 8.55L4.86 6.91L3.49 5.35L5.35 3.49L6.91 4.86zM10 7.400a2.600 2.600 0 1 0 0 5.200 2.600 2.600 0 0 0 0-5.200z" /></svg>
      </button>
      {open && (
        <div className="menu site-menu">
          <button onClick={() => { setOpen(false); useStore.getState().set({ tour: 'visite' }) }}>Visite guidée</button>
          {LINKS.map(([name, url]) => (
            <a key={url} href={url} target="_blank" rel="noopener" onClick={() => setOpen(false)}>{name}</a>
          ))}
        </div>
      )}
    </div>
  )
}
