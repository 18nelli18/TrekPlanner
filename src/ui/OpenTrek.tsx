import { useRef, useState } from 'react'
import { useStore } from '../store'
import { TrekError } from '../lib/trek'

const LIMIT = 30e6

/** Ouvre une fiche reçue. Renvoie ce qui ne va pas, s'il y a lieu. */
export async function openTrek(file: File): Promise<string | null> {
  try {
    if (file.size > LIMIT) throw new TrekError('Ce fichier est trop gros pour être une fiche .trek.')
    useStore.getState().importTrip(await file.text())
    return null
  } catch (e) {
    return e instanceof TrekError ? e.message : 'Ce fichier ne peut pas être lu.'
  }
}

export function OpenTrek() {
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // iOS grise les fichiers dont il ne connaît pas l'extension : au doigt, on les laisse tous choisir.
  const only = matchMedia('(pointer: coarse)').matches ? undefined : '.trek'
  return (
    <>
      <button className="btn icon" onClick={() => input.current?.click()} title="Ouvrir une fiche .trek" aria-label="Ouvrir une fiche .trek">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.500 15.500v-11h5l2 2h6V9M2.500 15.500 5 9h13l-2.500 6.500z" /></svg>
      </button>
      <input
        ref={input} type="file" accept={only} hidden
        onChange={async (e) => {
          const file = e.target.files?.[0]
          // Vidé, pour pouvoir rechoisir le même fichier.
          e.target.value = ''
          if (file) setProblem(await openTrek(file))
        }}
      />
      {problem && <p className="warn" role="alert">{problem}</p>}
    </>
  )
}
