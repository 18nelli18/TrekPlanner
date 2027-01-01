export class HttpError extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`)
  }
}

export async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  const res = await fetch(url, { ...init, signal })
  if (!res.ok) throw new HttpError(res.status)
  return (await res.json()) as T
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** File d'attente : `limit` requêtes à la fois, pour ménager les serveurs publics. */
export function queue(limit: number) {
  let active = 0
  const waiting: (() => void)[] = []
  const release = () => {
    active--
    waiting.shift()?.()
  }
  return async function run<T>(job: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve))
    active++
    try {
      return await job()
    } finally {
      release()
    }
  }
}

/** L'IGN limite le nombre de requêtes par seconde : au-delà, on patiente et on redemande. */
export async function retry<T>(job: () => Promise<T>): Promise<T> {
  for (const pause of [700, 2000]) {
    try {
      return await job()
    } catch (e) {
      if (!(e instanceof HttpError) || (e.status !== 429 && e.status < 500)) throw e
      await wait(pause + Math.random() * 500)
    }
  }
  return job()
}
