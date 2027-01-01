type WithSync = ServiceWorkerRegistration & { sync?: { getTags(): Promise<string[]>; register(tag: string): Promise<void> } }

export async function prepareOffline() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    throw new Error('Offline access requires a browser with service workers and a secure connection.')
  }
  const script = new URL('offline-sw.js', document.baseURI)
  const scope = new URL('./', script).href
  const registration = await navigator.serviceWorker.register(script.href, { scope, updateViaCache: 'none' })
  if (!registration.active) {
    const worker = registration.installing ?? registration.waiting
    if (!worker) throw new Error('Could not start offline access.')
    await new Promise<void>((resolve, reject) => {
      function check() {
        if (worker?.state === 'activated') resolve()
        else if (worker?.state === 'redundant') reject(new Error('Offline files could not be saved.'))
        else return
        worker.removeEventListener('statechange', check)
      }
      worker.addEventListener('statechange', check)
      check()
    })
  }
  // Private profiles may expose the API even when scheduling is disabled.
  try {
    const sync = (registration as WithSync).sync
    if (!sync) return false
    await sync.getTags()
    return true
  } catch {
    return false
  }
}

/** Registration is best effort. The running editor retries on startup, reconnect and focus too. */
export async function requestBackgroundSync() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  try {
    const registration: WithSync | undefined = await navigator.serviceWorker.getRegistration()
    if (registration?.active?.scriptURL === new URL('offline-sw.js', document.baseURI).href) {
      await registration.sync?.register('sruja-progress')
    }
  } catch {
    // Private browsing and browser policy can disable deferred work independently of offline reading.
  }
}
