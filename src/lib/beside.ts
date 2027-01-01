export interface Box { left: number; top: number; width: number; height: number }

const GAP = 14
const EDGE = 12

/** Place une fiche à côté de ce qu'elle explique, sans le couvrir ni sortir de l'écran. */
export function beside(target: Box | null, card: { width: number; height: number }, screen: { width: number; height: number }): { left: number; top: number } {
  const maxLeft = Math.max(EDGE, screen.width - card.width - EDGE)
  const maxTop = Math.max(EDGE, screen.height - card.height - EDGE)
  const clamp = (v: number, max: number) => Math.max(EDGE, Math.min(max, v))
  if (!target) return { left: clamp((screen.width - card.width) / 2, maxLeft), top: clamp((screen.height - card.height) / 2, maxTop) }
  const right = target.left + target.width
  const bottom = target.top + target.height
  const spots = [
    { left: right + GAP, top: target.top },
    { left: target.left, top: bottom + GAP },
    { left: target.left - card.width - GAP, top: target.top },
    { left: target.left, top: target.top - card.height - GAP },
  ].map((s, i) => (i % 2 ? { left: clamp(s.left, maxLeft), top: s.top } : { left: s.left, top: clamp(s.top, maxTop) }))
  const fits = spots.find((s) => s.left >= EDGE && s.left <= maxLeft && s.top >= EDGE && s.top <= maxTop)
  if (fits) return fits
  // Aucun côté n'est assez large : le bord de l'écran où la cible laisse le plus de place.
  return { left: clamp(target.left, maxLeft), top: target.top > screen.height - bottom ? EDGE : maxTop }
}
