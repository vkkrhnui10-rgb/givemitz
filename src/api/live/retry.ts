// ws-infra (phase 2, package 3): bounded retry for IDEMPOTENT reads only. A read that failed on the network or on a
// 5xx (mapped to NetworkError) is tried again after a short back-off; writes are never retried here (a write that may
// have landed is UncertainError and is retried only by the person, with the same request id).
import { NetworkError } from '../contracts'

export const READ_RETRY_DELAYS_MS = [400, 1200] as const
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** `fn` must already map errors (NetworkError = transient). Stops early when the browser reports offline. */
export async function withReadRetry<T>(fn: () => Promise<T>, delays: readonly number[] = READ_RETRY_DELAYS_MS, wait: (ms: number) => Promise<void> = sleep): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn() } catch (e) {
      if (!(e instanceof NetworkError) || i >= delays.length || offline()) throw e
      await wait(delays[i])
    }
  }
}
