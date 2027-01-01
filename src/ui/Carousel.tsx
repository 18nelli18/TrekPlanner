import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useStore } from '../store'
import type { Day } from '../lib/itinerary'
import { DayBlock } from './DayBlock'

/**
 * Sur téléphone : le récapitulatif, puis une fiche par jour, à faire glisser.
 * La fiche de devant décide de ce que montrent la carte et le profil.
 */
export function Carousel({ home, recap, foot, days, startDate }: { home: ReactNode; recap: ReactNode; foot: ReactNode; days: Day[]; startDate: string | null }) {
  const activeDay = useStore((s) => s.activeDay)
  const track = useRef<HTMLOListElement>(null)
  const tabs = useRef<HTMLElement>(null)
  const front = activeDay === null ? 0 : Math.min(activeDay + 1, days.length)

  const step = () => {
    const [a, b] = track.current!.children as unknown as HTMLElement[]
    return b ? b.offsetLeft - a.offsetLeft : 1
  }
  const visible = () => Math.round(track.current!.scrollLeft / step())

  const show = (i: number) => {
    const { set, focusOn } = useStore.getState()
    set({ activeDay: i ? i - 1 : null, hover: null })
    const coords = i ? days[i - 1].coords : days.flatMap((d) => d.coords)
    if (coords.length) focusOn(coords)
  }

  // Le jour peut aussi être choisi ailleurs : dans le profil, ou parce qu'un jour a disparu.
  const drawn = useRef(false)
  useLayoutEffect(() => {
    const still = !drawn.current || matchMedia('(prefers-reduced-motion: reduce)').matches
    track.current!.scrollTo({ left: front * step(), behavior: still ? 'instant' : 'smooth' })
    drawn.current = true
    const tab = tabs.current?.children[front] as HTMLElement | undefined
    if (tab) tabs.current!.scrollLeft = tab.offsetLeft - tabs.current!.clientWidth / 2 + tab.clientWidth / 2
  }, [front])

  const settle = useRef(() => {})
  settle.current = () => {
    const i = Math.min(visible(), days.length)
    if (track.current && i !== front) show(i)
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <>
      <div className="cards-bar">
        {home}
        {days.length > 0 && (
          <nav ref={tabs} className="card-tabs" aria-label="Fiches de la rando">
            {[null, ...days].map((d, i) => (
              <button key={i} aria-current={i === front || undefined} aria-label={d ? `Jour ${i}` : undefined} onClick={() => show(i)}>
                <span style={d ? ({ '--fluo': d.color } as CSSProperties) : undefined}>{d ? i : 'Récap'}</span>
              </button>
            ))}
          </nav>
        )}
      </div>
      <ol
        ref={track} className="carousel"
        onScroll={() => {
          clearTimeout(timer.current)
          timer.current = setTimeout(() => settle.current(), 100)
        }}
      >
        <li className="slide">{recap}</li>
        {days.map((d) => (
          <DayBlock key={d.start.id} day={d} last={d.index === days.length - 1} only={days.length === 1} startDate={startDate} card foot={d.index === days.length - 1 && foot} />
        ))}
      </ol>
    </>
  )
}
