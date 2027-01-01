import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { useItinerary } from '../useItinerary'
import { withRest, type Day } from '../lib/itinerary'
import { indexAtDistance, slopeAt } from '../lib/profile'
import { clock, km, metres } from '../lib/format'
import { label } from '../lib/names'
import { seekFlight } from '../map/useFlight'
import { useNarrow } from './useNarrow'

const M = { top: 22, right: 18, bottom: 40, left: 54 }
/** Teintes de bistre, la couleur des courbes de niveau, de plus en plus denses avec la pente. */
const SLOPES = [
  { upTo: 10, color: 'var(--pente-1)', label: 'moins de 10 %' },
  { upTo: 20, color: 'var(--pente-2)', label: '10 à 20 %' },
  { upTo: 30, color: 'var(--pente-3)', label: '20 à 30 %' },
  { upTo: Infinity, color: 'var(--pente-4)', label: 'plus de 30 %' },
]

function niceStep(span: number, target: number): number {
  const raw = span / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
}

/** Réduit les points à ce que la largeur peut montrer, et regroupe par classe de pente. */
function bands(day: Day, x: (m: number) => number, y: (m: number) => number, reach: number) {
  const out: { color: string; path: string }[] = []
  const base = y(-Infinity)
  let from = 0
  const classOf = (i: number) => SLOPES.findIndex((s) => Math.abs(slopeAt(day.d, day.ele, i, reach)) < s.upTo)
  let current = classOf(0)
  for (let i = 1; i < day.d.length; i++) {
    const c = i === day.d.length - 1 ? -1 : classOf(i)
    if (c === current) continue
    let path = `M${x(day.d[from]).toFixed(1)},${base}`
    for (let k = from; k <= i; k++) path += `L${x(day.d[k]).toFixed(1)},${y(day.ele[k]).toFixed(1)}`
    out.push({ color: SLOPES[current].color, path: `${path}V${base}Z` })
    from = i
    current = c
  }
  return out
}

const drawn = (days: Day[], active: number | null) => days.filter((d) => d.coords.length > 1 && (active === null || d.index === active))

/** Sous la carte. Sur téléphone, réduit à une vignette dans le coin de la carte, qui l'ouvre. */
export function Profile() {
  const narrow = useNarrow()
  const [open, setOpen] = useState(false)
  if (narrow && !open) return <Thumbnail onOpen={() => setOpen(true)} />
  return <FullProfile onClose={narrow ? () => setOpen(false) : undefined} />
}

const T = { size: 88, top: 12, foot: 10 }

function Thumbnail({ onOpen }: { onOpen: () => void }) {
  const { days } = useItinerary()
  const activeDay = useStore((s) => s.activeDay)
  const shown = drawn(days, activeDay)
  if (!shown.length) return null
  const total = shown.reduce((a, d) => a + d.distance, 0)
  const low = Math.min(...shown.map((d) => d.low))
  const span = Math.max(Math.max(...shown.map((d) => d.high)) - low, 120)
  const base = T.size - T.foot
  let from = 0
  const parts = shown.map((d) => {
    const x = (m: number) => ((from + m) / total) * T.size
    const every = Math.ceil(d.d.length / 60)
    const line = d.d
      .flatMap((m, i) => (i % every && i < d.d.length - 1 ? [] : [`${x(m).toFixed(1)},${(base - 7 - ((d.ele[i] - low) / span) * (base - 7 - T.top)).toFixed(1)}`]))
      .join('L')
    const part = { day: d, x0: x(0), x1: x(d.distance), line }
    from += d.distance
    return part
  })
  return (
    <button className="profile-mini" onClick={onOpen} aria-expanded={false} aria-label={activeDay === null ? 'Afficher le profil de la rando' : `Afficher le profil du jour ${activeDay + 1}`}>
      <svg viewBox={`0 0 ${T.size} ${T.size}`} aria-hidden="true">
        {parts.map(({ day, x0, x1, line }) => (
          <g key={day.index}>
            <path className="area" d={`M${x0},${base}L${line}V${base}Z`} />
            <path className="crest" d={`M${line}`} />
            <rect x={x0} y={base} width={x1 - x0} height={T.foot} fill={day.color} />
          </g>
        ))}
      </svg>
    </button>
  )
}

function FullProfile({ onClose }: { onClose?: () => void }) {
  const { days } = useItinerary()
  const activeDay = useStore((s) => s.activeDay)
  const hover = useStore((s) => s.hover)
  const rest = useStore((s) => s.trip.pace.rest)
  const flight = useStore((s) => s.flight)
  const set = useStore((s) => s.set)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  /** Sur téléphone, la carte garde la priorité sur le profil. */
  const H = width < 600 ? 128 : 176

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])

  const shown = useMemo(
    () => drawn(days, activeDay),
    [days, activeDay],
  )

  const plot = useMemo(() => {
    if (!shown.length) return null
    const offsets: number[] = []
    let total = 0
    for (const d of shown) {
      offsets.push(total)
      total += d.distance
    }
    const low = Math.min(...shown.map((d) => d.low))
    const high = Math.max(...shown.map((d) => d.high))
    const span = Math.max(high - low, 120)
    const stepY = niceStep(span, 4)
    const y0 = low - span * 0.12
    const y1 = low + span * 1.05
    const w = Math.max(80, width - M.left - M.right)
    const h = H - M.top - M.bottom
    const x = (m: number) => M.left + (m / total) * w
    const y = (m: number) => (m === -Infinity ? M.top + h : M.top + h - ((m - y0) / (y1 - y0)) * h)
    const stepX = Math.max(1000, niceStep(total, Math.max(3, w / 90)))
    const ticksX = Array.from({ length: Math.floor(total / stepX) + 1 }, (_, i) => i * stepX)
    const ticksY: number[] = []
    for (let v = Math.ceil(y0 / stepY) * stepY; v <= y1; v += stepY) ticksY.push(v)
    return {
      offsets, total, x, y, ticksX, ticksY, stepX,
      days: shown.map((d, i) => ({
        day: d,
        x0: x(offsets[i]),
        x1: x(offsets[i] + d.distance),
        bands: bands(d, (m) => x(offsets[i] + m), y, Math.max(80, (total / w) * 9)),
        line: d.d.map((m, k) => `${k ? 'L' : 'M'}${x(offsets[i] + m).toFixed(1)},${y(d.ele[k]).toFixed(1)}`).join(''),
      })),
    }
  }, [shown, width, H])

  const at = plot && hover ? shown.findIndex((d) => d.index === hover.day) : -1
  const cursor = plot && hover && at >= 0 && hover.i < shown[at].d.length ? { day: shown[at], offset: plot.offsets[at], i: hover.i } : null

  const move = (meters: number) => {
    if (!plot) return
    const m = Math.max(0, Math.min(plot.total - 0.01, meters))
    let k = plot.offsets.findLastIndex((o) => o <= m)
    if (k < 0) k = 0
    set({ hover: { day: shown[k].index, i: indexAtDistance(shown[k].d, m - plot.offsets[k]) } })
  }

  /** Mètres depuis le départ, sous le pointeur. */
  const under = (e: React.MouseEvent<SVGSVGElement>) =>
    plot ? ((e.clientX - e.currentTarget.getBoundingClientRect().left - M.left) / (width - M.left - M.right)) * plot.total : 0

  const tip = cursor && plot && (() => {
    const { day, i, offset } = cursor
    const slope = Math.round(slopeAt(day.d, day.ele, i, 80))
    const left = plot.x(offset + day.d[i])
    return { left, slope, flip: left > width - 190 }
  })()

  return (
    <section className="profile" aria-label="Profil altimétrique">
      <header>
        <h2>{activeDay === null || !shown.length ? 'Profil de la rando' : `Profil du jour ${activeDay + 1}`}</h2>
        {activeDay !== null && days.length > 1 && (
          <button className="link" onClick={() => set({ activeDay: null })}>Voir tous les jours</button>
        )}
        <ul className="legend" aria-label="Pente">
          <li>Pente</li>
          {SLOPES.map((s) => (
            <li key={s.label}><i style={{ background: s.color }} />{s.label}</li>
          ))}
        </ul>
        {onClose && (
          <button className="close" onClick={onClose} aria-label="Réduire le profil">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /></svg>
          </button>
        )}
      </header>
      <div ref={box} className="plot">
        {!plot ? (
          <p className="quiet">Le relief apparaît ici dès le deuxième point du tracé.</p>
        ) : (
          <>
            <svg
              width={width} height={H} tabIndex={0} role="img"
              aria-label={`Altitude de ${metres(Math.min(...shown.map((d) => d.low)))} à ${metres(Math.max(...shown.map((d) => d.high)))} sur ${km(plot.total)}. Flèches gauche et droite pour parcourir.`}
              onPointerMove={(e) => !flight && move(under(e))}
              onPointerLeave={() => !flight && set({ hover: null })}
              // Pendant le survol en 3D, toucher le profil emmène à cet endroit.
              onClick={(e) => flight && seekFlight(under(e))}
              onKeyDown={(e) => {
                const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                if (!dir) return
                e.preventDefault()
                const there = (cursor ? cursor.offset + cursor.day.d[cursor.i] : 0) + (dir * plot.total) / 120
                if (flight) seekFlight(there)
                else move(there)
              }}
            >
              {plot.ticksY.map((v) => (
                <g key={v}>
                  <line className="grid" x1={M.left} x2={width - M.right} y1={plot.y(v)} y2={plot.y(v)} />
                  <text className="axis" x={M.left - 8} y={plot.y(v) + 4} textAnchor="end">{metres(v)}</text>
                </g>
              ))}
              {plot.days.map(({ day, x0, x1, bands: b, line }, k) => (
                <g key={day.index}>
                  {b.map((s, i) => <path key={i} d={s.path} style={{ fill: s.color }} />)}
                  <path className="crest" d={line} />
                  {k < plot.days.length - 1 && <line className="night" x1={x1} x2={x1} y1={M.top - 6} y2={H - M.bottom} />}
                  {x1 - x0 > 110 && (
                    <text className="place" x={x1 - 6} y={M.top - 8} textAnchor="end">
                      {fitText(day.end.night?.place || label(day.end), x1 - x0 - 12)}
                    </text>
                  )}
                  <g className="day-tab" onClick={() => !flight && set({ activeDay: activeDay === day.index ? null : day.index, hover: null })}>
                    <rect x={x0 + 1} y={H - M.bottom + 1} width={Math.max(0, x1 - x0 - 2)} height={17} fill={day.color} />
                    {x1 - x0 > 24 && <text x={x0 + 7} y={H - M.bottom + 14}>{x1 - x0 > 56 ? `Jour ${day.index + 1}` : day.index + 1}</text>}
                  </g>
                </g>
              ))}
              {plot.ticksX.map((v) => (
                <text key={v} className="axis" x={plot.x(v)} y={H - 6} textAnchor={v === 0 ? 'start' : 'middle'}>
                  {v === 0 ? '0' : `${v / 1000} km`}
                </text>
              ))}
              {cursor && tip && (
                <g pointerEvents="none">
                  <line className="cross" x1={tip.left} x2={tip.left} y1={M.top} y2={H - M.bottom} />
                  <circle className="cross-dot" cx={tip.left} cy={plot.y(cursor.day.ele[cursor.i])} r={4.5} />
                </g>
              )}
            </svg>
            {cursor && tip && (
              <div className="readout" style={tip.flip ? { right: width - tip.left + 10 } : { left: tip.left + 10 }}>
                <b>{metres(cursor.day.ele[cursor.i])}</b>
                <span>km {km(cursor.day.d[cursor.i]).replace(/\s*km$/, '')} du jour {cursor.day.index + 1}</span>
                <span>pente {tip.slope > 0 ? '+' : tip.slope < 0 ? '−' : ''}{Math.abs(tip.slope)} %</span>
                <span>vers {clock(cursor.day.departure + withRest(cursor.day.t[cursor.i], rest))}</span>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}

/** Coupe un nom trop long pour sa bande (environ 6,3 px par signe à 13 px). */
function fitText(s: string, px: number): string {
  const max = Math.floor(px / 6.3)
  return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}
