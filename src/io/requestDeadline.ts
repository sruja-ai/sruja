/** Some supported browsers have AbortController but lack AbortSignal.any and timeout.
 * Keep the timer active through reading the response, then remove every listener. */
export async function withDeadline<T>(ms: number, sources: AbortSignal[], work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), ms)
  try {
    for (const source of sources) {
      checkActive(source)
      source.addEventListener('abort', cancel, { once: true })
    }
    const value = await work(controller.signal)
    checkActive(controller.signal)
    return value
  } finally {
    clearTimeout(timer)
    for (const source of sources) source.removeEventListener('abort', cancel)
  }
}

export function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError')
}
