import { useEffect, useState } from 'react'

/** Charge une donnée ; `undefined` pendant le chargement, `null` en cas d'échec. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setValue(undefined)
    load().then((v) => live && setValue(v), () => live && setValue(null))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}
