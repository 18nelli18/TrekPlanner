import { useState } from 'react'
import { useStore, type BaseMap, type OverlayId } from '../store'
import { REFUGE_KINDS } from '../lib/refuges'
import { STOP_KINDS } from '../lib/stops'
import { PLAN, tileUrl, TOP25, wmts } from '../lib/tiles'
import { symbolSvg } from '../map/symbols'
import { BivouacMark } from './Bivouac'
import { useOnline } from './useOnline'

/** Un vrai morceau de chaque fond, pris au même endroit (lac Blanc, Chamonix). */
const tile = (layer: string) => tileUrl(layer, '14/8505/5836')
const BASES: { id: BaseMap; label: string; img: string }[] = [
  { id: 'top25', label: 'TOP 25', img: tile(TOP25) },
  { id: 'plan', label: 'Plan IGN', img: tile(PLAN) },
  { id: 'photo', label: 'Vue aérienne', img: tile(wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg')) },
]

const OVERLAYS: { id: OverlayId; label: string; about: string }[] = [
  { id: 'refuges', label: 'Refuges.info', about: 'Refuges, cabanes, gîtes et sources' },
  { id: 'bivouac', label: 'Bivouac', about: 'Parcs, réserves et sites où il est réglementé' },
  { id: 'gares', label: 'Gares et arrêts', about: 'Trains, cars, navettes, téléphériques' },
  { id: 'photos', label: 'Photos des lieux', about: 'Images géolocalisées de Wikimedia Commons' },
  { id: 'rue', label: 'Street View', about: 'Cliquez sur une ligne verte. Ailleurs, clic droit ou appui long' },
  { id: 'balises', label: 'Itinéraires balisés', about: 'GR, tours et sentiers locaux' },
  { id: 'pentes', label: 'Pentes à plus de 30°', about: 'Carte des pentes IGN' },
]

function Symbol({ id }: { id: string }) {
  return <span className="symbol" aria-hidden="true" dangerouslySetInnerHTML={{ __html: symbolSvg(id, 20) }} />
}

export function LayersPanel() {
  const open = useStore((s) => s.layersOpen)
  const setOpen = (layersOpen: boolean) => useStore.getState().set({ layersOpen })
  const layers = useStore((s) => s.layers)
  const status = useStore((s) => s.layerStatus)
  const setLayers = useStore((s) => s.setLayers)
  const online = useOnline()
  const base = online ? layers.base : 'plan'
  const count = Object.values(layers.on).filter(Boolean).length

  const kinds = (field: 'refugeKinds' | 'stopKinds', list: { id: string; label: string }[]) => (
    <div className="kinds">
      {list.map((k) => (
        <label key={k.id}>
          <input
            type="checkbox" checked={!!layers[field][k.id]}
            onChange={(e) => setLayers((l) => ({ ...l, [field]: { ...l[field], [k.id]: e.target.checked } }))}
          />
          <Symbol id={k.id} />
          {k.label}
        </label>
      ))}
    </div>
  )

  return (
    <div className={open ? 'layers open' : 'layers'}>
      <button className="btn layers-toggle" aria-label={open ? 'Fermer les calques' : `Calques${count ? ` (${count})` : ''}`}
        aria-expanded={open} aria-controls="calques" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d={open ? 'm5 5 10 10M15 5 5 15' : 'm10 2.800 7.200 3.900-7.200 3.900-7.200-3.900zM2.800 10.200l7.200 3.900 7.200-3.900M2.800 13.700l7.200 3.900 7.200-3.900'} />
        </svg>
        <span>{open ? 'Fermer' : 'Calques'}</span>
        {!open && count > 0 && <small>{count}</small>}
      </button>
      {open && (
        <section id="calques" className="sheet" aria-label="Fond de carte et calques">
          <div className="bases" role="radiogroup" aria-label="Fond de carte">
            {BASES.map((b) => (
              <button key={b.id} role="radio" aria-checked={base === b.id} disabled={!online && b.id !== 'plan'} onClick={() => setLayers((l) => ({ ...l, base: b.id }))}>
                <img src={b.img} alt="" width="88" height="60" />
                {b.label}
              </button>
            ))}
          </div>
          <ul className="overlays">
            {OVERLAYS.map((o) => {
              const on = layers.on[o.id]
              return (
                <li key={o.id} data-calque={o.id}>
                  <label className="switch-row">
                    <span>
                      <b>{o.label}</b>
                      <small>{on && status[o.id] ? status[o.id] : o.about}</small>
                    </span>
                    <input
                      type="checkbox" role="switch" checked={on}
                      onChange={(e) => setLayers((l) => ({ ...l, on: { ...l.on, [o.id]: e.target.checked } }))}
                    />
                  </label>
                  {on && o.id === 'refuges' && kinds('refugeKinds', REFUGE_KINDS)}
                  {on && o.id === 'gares' && kinds('stopKinds', STOP_KINDS)}
                  {on && o.id === 'rue' && <GoogleKey />}
                  {on && o.id === 'bivouac' && <BivouacKey />}
                  {on && o.id === 'balises' && <TrailKey />}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}

function TrailKey() {
  return (
    <>
      <ul className="trail-key">
        <li><i style={{ background: '#b20303' }} />International</li>
        <li><i style={{ background: '#152eec' }} />National</li>
        <li><i style={{ background: '#ffa304' }} />Régional</li>
        <li><i style={{ background: '#7e32c6' }} />Local</li>
      </ul>
      <p className="hint">Zoomez pour lire le nom des sentiers locaux. À la souris, survolez-en un : tout son parcours ressort.</p>
      <p className="hint">Sans nom, le sentier vient de la carte TOP 25 : elle l'imprime en violet, mais la base de l'IGN ne le connaît pas.</p>
    </>
  )
}

function BivouacKey() {
  return (
    <>
      <ul className="biv-key">
        <li><BivouacMark status="interdit" />Interdit, ou interdit hors aires prévues</li>
        <li><BivouacMark status="conditions" />Autorisé sous conditions</li>
        <li><BivouacMark status="verifier" />À vérifier</li>
      </ul>
      <p className="hint">Clic droit ou appui long sur la carte : la règle du lieu. Hors zone, un arrêté de la mairie peut l'interdire.</p>
    </>
  )
}

function GoogleKey() {
  const key = useStore((s) => s.layers.googleKey)
  const setLayers = useStore((s) => s.setLayers)
  const [editing, setEditing] = useState(false)
  if (!editing)
    return (
      <p className="hint">
        {key ? "Avec votre clé, Street View cherche la vue la plus proche jusqu'à 500 m. " : "Sans clé Google, Street View ne cherche qu'à 50 m du point. "}
        <button className="link" onClick={() => setEditing(true)}>
          {key ? 'Modifier la clé' : 'Ajouter une clé pour chercher à 500 m'}
        </button>
      </p>
    )
  return (
    <form
      className="key-form"
      onSubmit={(e) => {
        e.preventDefault()
        const value = String(new FormData(e.currentTarget).get('cle') ?? '').trim()
        setLayers((l) => ({ ...l, googleKey: value }))
        setEditing(false)
      }}
    >
      <label htmlFor="cle-google">Clé Maps JavaScript API, gardée dans ce navigateur</label>
      <div>
        <input id="cle-google" name="cle" defaultValue={key} autoComplete="off" spellCheck={false} />
        <button className="btn">Enregistrer</button>
      </div>
    </form>
  )
}
