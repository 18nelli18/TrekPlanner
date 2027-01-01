import { useEffect, useRef, useState } from 'react'
import type { LngLat } from '../types'
import { useStore } from '../store'
import { openPanorama, streetEmbedUrl, streetViewUrl } from '../lib/google'
import { metres } from '../lib/format'

const close = () => useStore.getState().set({ street: null })

/** Avec une clé, Google cherche la vue la plus proche jusqu'à 500 m. */
function Panorama({ at, apiKey }: { at: LngLat; apiKey: string }) {
  const el = useRef<HTMLDivElement>(null)
  const [note, setNote] = useState('Recherche de la vue la plus proche…')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    const say = (text: string, bad: boolean) => {
      if (!live) return
      setNote(text)
      setFailed(bad)
    }
    const refused = () => say('Google refuse cette clé. Vérifiez que Maps JavaScript API est activée.', true)
    window.addEventListener('google-auth-failure', refused)
    openPanorama(el.current!, at, apiKey).then(
      (away) => say(away < 20 ? 'Vue prise ici.' : `Vue la plus proche, à ${metres(Math.round(away / 10) * 10)} du repère.`, false),
      (e: Error) => say(e.message, true),
    )
    return () => {
      live = false
      window.removeEventListener('google-auth-failure', refused)
    }
  }, [at, apiKey])
  return (
    <>
      <div className="street-view">
        <div ref={el} className="viewer-frame" hidden={failed} />
      </div>
      <p className="hint" role="status">{note}</p>
    </>
  )
}

/** Street View posé sur la carte. Le repère se déplace sur la carte, la vue suit. */
export function StreetWindow() {
  const street = useStore((s) => s.street)
  const key = useStore((s) => s.layers.googleKey)
  const [large, setLarge] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)
  const open = !!street
  useEffect(() => {
    if (open) closeRef.current?.focus()
    else setLarge(false)
  }, [open])
  if (!street) return null
  const { at, name } = street
  return (
    <section className={large ? 'street large' : 'street'} role="dialog" aria-label="Street View">
      <header>
        <h2>Street View</h2>
        <p>{name}</p>
        <button className="link" onClick={() => setLarge(!large)}>{large ? 'Réduire' : 'Agrandir'}</button>
        <button ref={closeRef} className="close" onClick={close} aria-label="Fermer Street View">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
      </header>
      {key ? (
        <Panorama key={at.join()} at={at} apiKey={key} />
      ) : (
        <>
          <div className="street-view">
            <iframe key={at.join()} className="viewer-frame" src={streetEmbedUrl(at)} title="Google Street View" allow="fullscreen" />
          </div>
          <p className="hint">
            Pas d'image ? Google cherche à 50 m du repère : cliquez ailleurs sur la carte.{' '}
            <a href={streetViewUrl(at)} target="_blank" rel="noopener">Voir où il y en a</a>
          </p>
        </>
      )}
    </section>
  )
}
