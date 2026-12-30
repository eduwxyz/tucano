/**
 * The words the core says (an error, "sim"/"não"), in Portuguese, as the Swift's
 * String(localized:) keys: the app sets `translate` to its own strings (English, …).
 */
export const L = {
  translate: ((text: string) => text) as (text: string) => string,

  t(text: string): string {
    return L.translate(text)
  },
}

/** What a cancelled wait (or line) throws: Kotlin's CancellationException. */
export class CancellationError extends Error {
  constructor(message = 'cancelled') {
    super(message)
    this.name = 'CancellationError'
  }
}

/**
 * Kotlin's `delay(ms)`: waits this long. With a signal, it ends as soon as the signal aborts,
 * throwing a CancellationError (a cancelled coroutine's delay throws).
 */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancellationError())
    const onAbort = () => {
      clearTimeout(timer)
      reject(new CancellationError())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, Math.max(0, ms))
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
