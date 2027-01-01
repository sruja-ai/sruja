import { firebaseAuth } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { resumeProgress } from '../io/resumeProgress.ts'

type Clients = { matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly { url: string }[]> }

/** Use the same verified session and conditional writes as the editor. No token is queued. */
export async function syncOffline() {
  if (!sharingOn()) return
  const { clients, registration } = globalThis as unknown as { clients: Clients; registration: ServiceWorkerRegistration }
  const root = new URL(registration.scope)
  const editorOpen = (await clients.matchAll({ type: 'window', includeUncontrolled: true })).some(client => {
    const url = new URL(client.url)
    if (url.search === '?check=1' && !url.hash) return false
    return url.origin === root.origin && (url.pathname === root.pathname || url.pathname === root.pathname + 'index.html')
  })
  const auth = firebaseAuth()
  if (!auth.available || !await auth.idToken()) return
  const uid = auth.current()?.uid
  // When an editor owns a queued plan, defer to its reconnect handler. Reject while
  // work remains so the browser can retry if that tab closes during the write.
  if (uid && await resumeProgress(uid, editorOpen ? 'defer' : 'background')) throw new Error('Retry account sync later.')
}
