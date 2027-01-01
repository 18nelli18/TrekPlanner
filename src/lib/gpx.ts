import type { Trip } from '../types'
import type { Itinerary } from './itinerary'
import { label } from './names'

const esc = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!)

/** Un fichier, une trace par jour, les nuits en points d'intérêt, les repas en description. */
export function toGpx(trip: Trip, itinerary: Itinerary): string {
  const nights = itinerary.days
    .filter((d) => d.end.night)
    .map((d) => {
      const n = d.end.night!
      const desc = [n.booked ? 'Réservé' : '', n.notes].filter(Boolean).join('. ')
      return (
        `  <wpt lat="${d.end.lat}" lon="${d.end.lng}"><name>${esc(`Nuit ${d.index + 1} : ${n.place || label(d.end)}`)}</name>` +
        `${desc ? `<desc>${esc(desc)}</desc>` : ''}<sym>Campground</sym></wpt>`
      )
    })
  const tracks = itinerary.days.map((d) => {
    const pts = d.coords.map(
      ([lng, lat], i) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"><ele>${d.ele[i].toFixed(1)}</ele></trkpt>`,
    )
    const { breakfast, dinner } = d.start.meals ?? {}
    const food = [breakfast?.trim() && `Petit déj : ${breakfast.trim()}`, dinner?.trim() && `Soir : ${dinner.trim()}`].filter(Boolean).join('. ')
    const desc = food ? `<desc>${esc(food)}</desc>` : ''
    return `  <trk><name>${esc(`Jour ${d.index + 1} : ${label(d.start)} - ${label(d.end)}`)}</name>${desc}\n    <trkseg>\n${pts.join('\n')}\n    </trkseg>\n  </trk>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TrekPlanner" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(trip.name)}</name></metadata>
${[...nights, ...tracks].join('\n')}
</gpx>
`
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
