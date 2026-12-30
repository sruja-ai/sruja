import { digest, type DiagramScope, type Selection } from './oauth.ts'

// Fixed public examples. The marker cannot be a share ID. Bind grants to the
// fixture so a deployment cannot replace the data someone approved.
function example(name: string, from: string, to: string) {
  const id = name.toLowerCase()
  const source = from.toLowerCase()
  const target = to.toLowerCase()
  return { id, name, model: {
    version: 1,
    nodes: [
      { id: source, name: from, type: 'service', props: { instances: 2, stateless: true, autoscaling: false } },
      { id: target, name: to, type: 'database', props: { replicas: 1, backups: true, stateful: true } },
    ],
    edges: [{ id: id + 'Write', from: source, to: target, label: 'writes',
      props: { call: 'sync', interaction: 'writes', protocol: 'sql', timeoutMs: 2000, retries: 0, circuitBreaker: false } }],
    layout: { [source]: { x: 60, y: 120, w: 200, h: 80 }, [target]: { x: 400, y: 120, w: 200, h: 80 } },
    dismissed: [], packs: [{ id: 'core', version: '1.0.0' }], flows: [],
  } }
}

const diagrams = [example('Checkout', 'Orders', 'Store'), example('Shipping', 'Dispatch', 'Shipments')]
const diagramJson = JSON.stringify({ documentId: 'sruja-review-example', diagrams })
const revision = digest(diagramJson)
export const sampleRecord = { id: 'sample:v1', version: 1, createdAt: new Date(0), diagramJson }

export function sampleSelection(owner: string, input: unknown): Selection | null {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 3
    || !('checkout' in input) || !('shipping' in input) || !('drafts' in input)) return null
  const { checkout, shipping, drafts } = input
  if (typeof checkout !== 'boolean' || typeof shipping !== 'boolean' || typeof drafts !== 'boolean') return null
  if (!checkout && !shipping && !drafts) return null
  const scope = (diagram: string): DiagramScope => ({ link: sampleRecord.id, version: 1, createdAt: 0, revision, diagram })
  const primary = checkout || shipping ? scope(checkout ? '0' : '1') : { link: '', version: 0, createdAt: 0, diagram: '', revision: '' }
  return { owner, temporary: true, drafts, ...primary, ...(checkout && shipping && { related: [scope('1')] }) }
}

export function sampleBase(grant: Selection) {
  if (!grant.temporary || (grant.diagram !== '0' && grant.diagram !== '1')) return null
  const related = grant.related ?? []
  if (related.length && (related.length !== 1 || grant.diagram !== '0' || related[0]?.diagram !== '1')) return null
  if (![grant, ...related].every(s => s.link === sampleRecord.id && s.version === 1 && s.createdAt === 0
    && s.revision === revision && !s.delegation && !s.decisionKeys)) return null
  return diagrams[Number(grant.diagram)]
}
