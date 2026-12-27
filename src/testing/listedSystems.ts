import { firebaseAuth, firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchTeamHead, shareFetchIs, shareServiceIs } from '../io/share.ts'
import { setDirectoryListed } from '../io/workspaceDirectory.ts'
import { fakeTeamService } from './teamService.ts'

export const BEN: SignedIn = { uid: 'ben', email: 'ben@acme.example', hd: 'acme.example' }

type Published = { id: string; title: string; owner?: string; inside?: string; isNested?: boolean }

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
  /** Publishes a system: an Orders API block that opens a diagram holding the block named by `inside`, unless `isNested` is false. */
  const publish = async ({ id, title, owner = '', inside = 'Ledger', isNested = true }: Published) => {
    const block = (name: string, opens?: string) => ({ id: 'b0', type: 'service', name, props: {}, ...(opens ? { opens } : {}) })
    const drawn = (nodes: object[]) => ({ version: 1, nodes, edges: [], layout: { b0: { x: 0, y: 0, w: 180, h: 80 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] })
    const top = { id: 'top', name: title, systemId: 's', parent: null, model: { ...drawn([block('Orders API', isNested ? 'in' : undefined)]), ...(owner ? { about: { owner } } : {}) } }
    const nested = { id: 'in', name: 'API, inside', systemId: 's', parent: { diagramId: 'top', blockId: 'b0' }, model: drawn([block(inside)]) }
    const diagram = { version: 2, systems: [{ id: 's', name: title, rootDiagramId: 'top' }], diagrams: isNested ? [top, nested] : [top] }
    const head = await fetchTeamHead(id, 'ana')
    const sent = await sendTeamShare(id, { title, days: 30, note: '', summary: '', lastSeen: head.ok ? head.value.version : null, diagram }, 'ana')
    if (!sent.ok) throw new Error(`"${title}" was not published`)
  }
  return {
    service,
    signIn: (next: SignedIn | null) => {
      who = next
      heard.forEach((hear) => hear(next))
    },
    publish,
    list: async (system: Published) => {
      await publish(system)
      if (!(await setDirectoryListed(system.id, true, 'ana')).ok) throw new Error(`"${system.title}" was not listed`)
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
