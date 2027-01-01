import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { resumeProgress } from '../io/resumeProgress.ts'

type Clients = { matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly { url: string; postMessage(message: string): void }[]> }

/** Use the same verified session and conditional writes as the editor. No token is queued. */
export async function syncOffline() {
  if (!sharingOn()) return
  const { clients, registration } = globalThis as unknown as { clients: Clients; registration: ServiceWorkerRegistration }
  const root = new URL(registration.scope)
  const pages = (await clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(client => {
    const url = new URL(client.url)
    return url.origin === root.origin && (url.pathname === root.pathname || url.pathname === root.pathname + 'index.html')
  })
  if (pages.length) {
    // The open editor may be resolving a conflict or writing a newer selection.
    for (const page of pages) page.postMessage('sruja-progress')
    return
  }
  const auth = firebaseAuth()
  if (!auth.available || !await auth.idToken()) return
  const uid = auth.current()?.uid
  if (uid && await resumeProgress(uid, true)) throw new Error('Retry account sync later.')
}
