import { servicesAddressedIn } from '../io/deployed/serviceAddresses.ts'
import { readCompose, readEnvironment } from '../io/deployed/compose.ts'
import { readKubernetes } from '../io/deployed/k8s.ts'
import { parseYamlDocuments } from '../io/deployed/yaml.ts'
import { impactOf } from '../io/impact.ts'
import type { Model } from '../model/types.ts'

type Service = { environment?: unknown; profiles?: unknown; depends_on?: unknown }
type Rule = { condition?: string; required?: boolean }

function relation(service: Service, name: string) {
  const deps = service.depends_on
  if (Array.isArray(deps)) return deps.includes(name) ? 'depends_on' : 'environment address'
  if (!deps || typeof deps !== 'object' || !Object.hasOwn(deps, name)) return 'environment address'
  const rule = (deps as Record<string, Rule>)[name]
  if (rule?.required === false) return 'optional'
  if (rule?.condition === 'service_healthy') return 'depends_on · healthy'
  if (rule?.condition === 'service_completed_successfully') return 'depends_on · completed'
  return 'depends_on'
}

export function analyze(text: string, local: boolean) {
  const docs = parseYamlDocuments(text)
  const kubernetes = local && docs.some(doc => doc && typeof doc === 'object' && 'apiVersion' in doc && 'kind' in doc)
  const services = (docs[0] as { services?: Record<string, Service> } | null)?.services
  if (!kubernetes && (!services || docs.length !== 1 || Object.keys(services).length > 80 ||
    Object.values(services).some(s => !s || typeof s !== 'object' || Array.isArray(s)))) return null
  const read = kubernetes ? readKubernetes(text) : readCompose(text)
  if (!read.ok || read.model.nodes.length > 80 || read.model.edges.length > 240) return null
  const names = new Map(read.model.nodes.map(n => [n.id, n.name]))
  if ([...names.values()].some(name => !/^[a-zA-Z0-9_.-]{1,128}$/.test(name))) return null
  const optional: string[] = []
  const nodes = read.model.nodes.filter(node => {
    if (kubernetes || !Object.hasOwn(services![node.name]!, 'profiles')) return true
    optional.push(node.name)
    return false
  })
  if (!nodes.length) return null
  const active = new Set(nodes.map(n => n.id))
  // The reader collapses multiple declarations for the same pair into one edge.
  // An optional startup rule cannot cancel an independently configured endpoint.
  const known = new Map([...names.values()].map(name => [name, undefined]))
  const addresses = new Map<string, string[]>()
  const edges = read.model.edges.flatMap(edge => {
    const from = names.get(edge.from)!
    const to = names.get(edge.to)!
    if (!active.has(edge.from)) return []
    let label = kubernetes ? (edge.props.interaction === 'unspecified' ? 'environment address' : 'manifest route')
      : relation(services![from]!, to)
    if (label === 'optional') {
      const hosts = addresses.get(from) ?? servicesAddressedIn(readEnvironment(services![from]!.environment), known)
      addresses.set(from, hosts)
      if (hosts.includes(to)) label = 'environment address'
    }
    if (!active.has(edge.to) || label === 'optional') {
      optional.push(from + ' → ' + to)
      return []
    }
    return [{ ...edge, label }]
  })
  const layout = Object.fromEntries(nodes.map(n => [n.id, read.model.layout[n.id]!]))
  const model: Model = { ...read.model, layout, nodes, edges }
  const diagram = { id: 'check', systemId: 'check', name: 'Deployment', model, savedAt: 0, parent: null, viewport: { x: 0, y: 0, zoom: 1 } }
  const targets = nodes.map(node => {
    const impact = impactOf([diagram], diagram.id, node.id)
    // Impact steps carry outgoing edges and omit the target itself.
    const paths = impact.dependents.map(({ steps }) => ({
      steps: [...steps, { diagramId: diagram.id, blockId: node.id, name: node.name, edgeId: undefined }],
    })).sort((a, b) => b.steps.length - a.steps.length)
    return { id: node.id, name: node.name, paths, cycle: impact.cycles.length > 0 }
  }).sort((a, b) => b.paths.length - a.paths.length)
  return { model, targets, optional, warnings: read.warnings.length, format: kubernetes ? 'Kubernetes' : 'Compose' }
}

export type Analysis = NonNullable<ReturnType<typeof analyze>>
