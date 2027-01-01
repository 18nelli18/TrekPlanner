import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HttpError, retry } from './net'

describe('nouvel essai', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const failing = (status: number, times: number) => {
    let n = 0
    return vi.fn(async () => {
      if (n++ < times) throw new HttpError(status)
      return 'ok'
    })
  }
  it('redemande quand le serveur est saturé', async () => {
    const job = failing(429, 2)
    const result = retry(job)
    await vi.runAllTimersAsync()
    expect(await result).toBe('ok')
    expect(job).toHaveBeenCalledTimes(3)
  })
  it("renonce après trois refus, et tout de suite si la demande est mauvaise", async () => {
    const [busy, wrong] = [failing(503, 9), failing(400, 9)]
    const results = Promise.allSettled([retry(busy), retry(wrong)])
    await vi.runAllTimersAsync()
    expect((await results).map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect([busy.mock.calls.length, wrong.mock.calls.length]).toEqual([3, 1])
  })
})
