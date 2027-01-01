import { useStore } from '../store'
import { useOffline } from '../lib/offline'
import { useOnline } from './useOnline'

/** Sans réseau, dit pourquoi la carte a changé ou reste vide. */
export function OfflineNote() {
  const online = useOnline()
  const id = useStore((s) => s.trip.id)
  const saved = useOffline((s) => s.saved[id]?.complete)
  if (online) return null
  return (
    <p className="offline" role="status">
      {saved ? 'Hors ligne. La carte montre le Plan IGN téléchargé.' : "Hors ligne. Cette rando n'a pas été téléchargée."}
    </p>
  )
}
