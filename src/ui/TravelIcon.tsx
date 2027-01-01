import type { TravelMode } from '../types'

const CAR = 'M3 13.500v-3l2-5h10l2 5v3zM3.500 10.500h13M5.500 13.500V16M14.500 13.500V16'
const BUS = 'M5.500 3.500h9A1.500 1.500 0 0 1 16 5v10H4V5a1.500 1.500 0 0 1 1.500-1.500zM4 10.500h12M6.500 15v2M13.500 15v2'
const PATHS: Record<TravelMode, string> = {
  train: 'M7 2.500h6A2.500 2.500 0 0 1 15.500 5v7a2.500 2.500 0 0 1-2.500 2.500H7A2.500 2.500 0 0 1 4.500 12V5A2.500 2.500 0 0 1 7 2.500zM4.500 9h11M7.500 14.500 6 17.500M12.500 14.500l1.500 3',
  car: BUS,
  navette: BUS,
  tram: 'M7 5h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM5 10.500h10M10 5V2M7 2h6M7.500 15 6 17.500M12.500 15l1.500 2.500',
  cable: 'M2.500 5.500l15-3M10 4v4M6 8h8a1.500 1.500 0 0 1 1.500 1.500V15A1.500 1.500 0 0 1 14 16.500H6A1.500 1.500 0 0 1 4.500 15V9.500A1.500 1.500 0 0 1 6 8zM4.500 12.500h11',
  voiture: CAR,
  covoiturage: CAR,
  taxi: `${CAR}M8 2.800h4`,
  bateau: 'M3 12.500h14l-2 4.500H5zM10 12.500V3l5 6.500h-5',
  avion: 'm17 3-14 6 5.500 2.500L11 17zM17 3l-8.500 8.500',
  pied: 'M10.500 2.500a1 1 0 1 0 .1 0M10.500 6.500 9 11.500l3 2 .8 4M9 11.500l-1 3L6 17.500M6.500 10l1-2.500 3-1 1.800 2.500 2.200.8',
  autre: 'M3.500 10h13M12 5.500l4.500 4.500-4.500 4.500',
}

export const TravelIcon = ({ mode }: { mode: TravelMode }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d={PATHS[mode]} /></svg>
)
