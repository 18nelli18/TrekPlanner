import { useSyncExternalStore } from 'react'

/** Écran de téléphone : la même limite que dans styles.css. */
const narrow = matchMedia('(max-width: 760px)')
const listen = (tell: () => void) => {
  narrow.addEventListener('change', tell)
  return () => narrow.removeEventListener('change', tell)
}
export const useNarrow = () => useSyncExternalStore(listen, () => narrow.matches)
