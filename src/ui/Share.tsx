import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { useItinerary } from '../useItinerary'
import { download, toGpx } from '../lib/gpx'
import { fileName, hasTravel, toTrek } from '../lib/trek'

/** Sur téléphone, le panneau de partage du système (messages, mail, AirDrop). Ailleurs, un fichier à envoyer soi-même. */
async function send(name: string, content: string) {
  const type = 'application/octet-stream'
  const file = new File([content], name, { type })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  download(name, content, type)
}

/** Icône « Partager » et ses deux sorties : le tracé seul, ou toute la rando. */
export function Share() {
  const trip = useStore((s) => s.trip)
  const itinerary = useItinerary()
  const [open, setOpen] = useState(false)
  const [travel, setTravel] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      box.current?.querySelector('button')?.focus()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])

  const then = (job: () => void) => () => {
    job()
    setOpen(false)
  }
  return (
    <div className="share" ref={box}>
      <button className="theme" aria-expanded={open} aria-label="Partager" title="Partager" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 12V2.800M6.700 6 10 2.800 13.300 6M7 8.800H4.500v8h11v-8H13" /></svg>
      </button>
      {open && (
        <div className="menu share-menu">
          <button disabled={itinerary.pending} onClick={then(() => void send(`${fileName(trip)}.trek`, toTrek(trip, useStore.getState().legs, travel)))}>
            <b>Partager la fiche</b>
            <small>Toute la rando dans un fichier .trek, à ouvrir depuis ce site : tracé, nuits, repas et notes.</small>
          </button>
          {hasTravel(trip) && (
            <label className="check">
              <input type="checkbox" checked={travel} onChange={(e) => setTravel(e.target.checked)} />
              <span>Avec mes trajets aller et retour<small>Ils montrent d'où vous partez.</small></span>
            </label>
          )}
          <button disabled={itinerary.pending} onClick={then(() => download(`${fileName(trip)}.gpx`, toGpx(trip, itinerary), 'application/gpx+xml'))}>
            <b>Exporter en GPX</b>
            <small>Le tracé seul, pour une montre, un GPS ou une autre application.</small>
          </button>
          {itinerary.pending && <p className="menu-note">Calcul du tracé en cours…</p>}
        </div>
      )}
    </div>
  )
}
