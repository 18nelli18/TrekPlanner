import { create } from 'zustand'

const KEY = 'trace.theme'
const system = matchMedia('(prefers-color-scheme: dark)')

function chosen(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
/** Le même calcul est fait dans index.html, avant le premier affichage. */
const current = () => (chosen() ?? (system.matches ? 'sombre' : 'clair')) === 'sombre'

/** Clair ou sombre : comme l'appareil, tant que la personne n'a pas choisi autrement. */
export const useTheme = create<{ dark: boolean; toggle: () => void }>((set, get) => ({
  dark: current(),
  toggle: () => {
    const dark = !get().dark
    try {
      // Revenir au réglage de l'appareil, c'est recommencer à le suivre.
      if (dark === system.matches) localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, dark ? 'sombre' : 'clair')
    } catch {
      /* stockage bloqué */
    }
    set({ dark })
  },
}))

const paint = () => document.documentElement.classList.toggle('sombre', useTheme.getState().dark)
paint()
useTheme.subscribe(paint)
const follow = () => useTheme.setState({ dark: current() })
system.addEventListener('change', follow)
// Changé dans un autre onglet.
addEventListener('storage', (e) => e.key === KEY && follow())
