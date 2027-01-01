import { useEffect, useState } from 'react'
import { MapView } from './map/MapView'
import { useStore } from './store'
import { TripPanel } from './ui/TripPanel'
import { Toolbar } from './ui/Toolbar'
import { FlightBar } from './ui/FlightBar'
import { LayersPanel } from './ui/LayersPanel'
import { Profile } from './ui/Profile'
import { SearchBox } from './ui/SearchBox'
import { Viewer } from './ui/Viewer'
import { OfflineNote } from './ui/OfflineNote'
import { openTrek } from './ui/OpenTrek'
import { PlaceCard } from './ui/PlaceCard'
import { StreetWindow } from './ui/StreetWindow'
import { TravelWindow } from './ui/TravelWindow'
import { Tour } from './ui/Tour'

const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, select')

export function App() {
  const pick = useStore((s) => s.pick)
  const listing = useStore((s) => s.listing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      if (e.key === 'Escape') {
        if (s.viewer) s.set({ viewer: null })
        else if (s.voyage) s.set({ voyage: null })
        else if (s.street) s.set({ street: null })
        else if (s.pick) s.set({ pick: null })
        else if (s.flight) s.set({ flight: false })
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing(e.target)) {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Une fiche .trek déposée n'importe où sur la fenêtre s'ouvre ; sans cela, le navigateur quitterait l'appli pour l'afficher.
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    const carries = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
    const over = (e: DragEvent) => carries(e) && e.preventDefault()
    const drop = async (e: DragEvent) => {
      if (!carries(e)) return
      e.preventDefault()
      const file = e.dataTransfer!.files[0]
      if (file) setProblem(await openTrek(file))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
  useEffect(() => {
    if (!problem) return
    const timer = setTimeout(() => setProblem(null), 6000)
    return () => clearTimeout(timer)
  }, [problem])

  // Une fiche ou Street View s'ouvre sur la carte : la fenêtre du trajet lui laisse la place.
  const street = useStore((s) => s.street)
  useEffect(() => {
    if (pick || street) useStore.getState().set({ voyage: null })
  }, [pick, street])

  // Le survol en 3D occupe la carte : ouvrir autre chose dessus y met fin.
  const flight = useStore((s) => s.flight)
  const busy = useStore((s) => !!(s.pick || s.street || s.voyage || s.viewer || s.listing))
  useEffect(() => {
    if (busy) useStore.getState().set({ flight: false })
  }, [busy])

  return (
    <div className="app" data-vol={flight || undefined}>
      <TripPanel />
      <main className="scene">
        <div className="map-area">
          <MapView />
          <div className="map-left">
            <div className="map-top">
              <SearchBox />
              {!listing && <Toolbar />}
            </div>
            <OfflineNote />
            {problem && <p className="offline" role="alert">{problem}</p>}
            {pick && <PlaceCard key={pick.at.join()} pick={pick} />}
          </div>
          <LayersPanel />
          {flight && <FlightBar />}
          <StreetWindow />
          <Viewer />
        </div>
        {!listing && <Profile />}
        <TravelWindow />
      </main>
      <Tour />
    </div>
  )
}
