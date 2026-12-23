import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { sendTeamShare, shareFetchIs, shareServiceIs } from '../io/share.ts'
import { setDirectoryListed } from '../io/workspaceDirectory.ts'
import { fakeTeamService } from './teamService.ts'

export const BEN: SignedIn = { uid: 'ben', email: 'ben@acme.example', hd: 'acme.example' }

type Listed = { id: string; title: string; owner?: string; inside?: string }

/** Signs ben in to a team service that ana has published to. `signIn` changes who is signed in, and tells the page. */
export function listedSystems() {
  const originalAuth = firebaseAuth()
  const service = fakeTeamService()
  service.signUp('ana', 'acme.example')
  service.signUp('ben', 'acme.example')
  let who: SignedIn | null = BEN
  const heard = new Set<(who: SignedIn | null) => void>()
  shareServiceIs('https://share.example')
  shareFetchIs(service.request)
  firebaseAuthIs({
    ...originalAuth,
    available: true,
    current: () => who,
    idToken: async () => who?.uid ?? null,
    whenChanged: (hear) => {
      heard.add(hear)
      return () => heard.delete(hear)
    },
  })
  return {
    service,
    signIn: (next: SignedIn | null) => {
      who = next
      heard.forEach((hear) => hear(next))
    },
    /** Publishes and lists a system: an Orders API block that opens a diagram holding the block named by `inside`. */
    list: async ({ id, title, owner = '', inside = 'Ledger' }: Listed) => {
      const block = (name: string, opens?: string) => ({ id: 'b0', type: 'service', name, props: {}, ...(opens ? { opens } : {}) })
      const drawn = (nodes: object[]) => ({ version: 1, nodes, edges: [], layout: { b0: { x: 0, y: 0, w: 180, h: 80 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] })
      const diagram = {
        version: 2,
        systems: [{ id: 's', name: title, rootDiagramId: 'top' }],
        diagrams: [
          { id: 'top', name: title, systemId: 's', parent: null, model: { ...drawn([block('Orders API', 'in')]), about: { owner } } },
          { id: 'in', name: 'API, inside', systemId: 's', parent: { diagramId: 'top', blockId: 'b0' }, model: drawn([block(inside)]) },
        ],
      }
      const sent = await sendTeamShare(id, { title, days: 30, note: '', summary: '', lastSeen: null, diagram }, 'ana')
      const listed = await setDirectoryListed(id, true, 'ana')
      if (!sent.ok || !listed.ok) throw new Error(`"${title}" was not listed`)
    },
    unlist: (id: string) => setDirectoryListed(id, false, 'ana'),
    stop: (id: string) => service.request(`https://share.example/s/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ana' } }),
    dispose: () => {
      shareServiceIs(null)
      shareFetchIs((input, init) => globalThis.fetch(input, init))
      firebaseAuthIs(originalAuth)
    },
  }
}
