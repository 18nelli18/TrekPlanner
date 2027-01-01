/** Petit stockage clé-valeur sur IndexedDB : tracés calculés, tuiles d'arrêts et de refuges. */
let db: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('trace', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('kv')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return db
}

export async function kvGet<T>(key: string, maxAgeMs = Infinity): Promise<T | undefined> {
  try {
    const store = (await open()).transaction('kv').objectStore('kv')
    const entry = await new Promise<{ at: number; value: T } | undefined>((resolve, reject) => {
      const req = store.get(key)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    return entry && Date.now() - entry.at < maxAgeMs ? entry.value : undefined
  } catch {
    return undefined
  }
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  try {
    const store = (await open()).transaction('kv', 'readwrite').objectStore('kv')
    store.put({ at: Date.now(), value }, key)
  } catch {
    /* le cache est un confort : sans lui, on refait la requête */
  }
}
