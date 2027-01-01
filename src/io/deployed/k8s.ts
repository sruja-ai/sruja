import type { Props } from '../../model/types.ts'
import { buildDeployedModel, typeFromImage } from './shared.ts'
import type { DeployedReadResult, DraftBlock, DraftLink } from './shared.ts'
import { addressedHosts } from './serviceAddresses.ts'
import { parseYamlDocuments } from './yaml.ts'

type K8sObject = {
  apiVersion?: string
  kind?: string
  metadata?: { name?: string; namespace?: string; labels?: Record<string, string> }
  spec?: Record<string, unknown>
  items?: unknown[]
}

/**
 * Reads Kubernetes manifests (multi-document YAML or JSON, including `List` objects) in the browser (spec 19, N.6):
 * - Deployments and StatefulSets become services or stores (classified from container images), with `spec.replicas` mapped to instances/replicas.
 * - CronJobs and Jobs become jobs.
 * - Ingresses and Services become doors (`apiGateway` / `loadBalancer`) linked to matching workloads via label selectors.
 * - The address of a Service in a container's `env` becomes a connection to what that Service leads to.
 */
export function readKubernetes(text: string): DeployedReadResult {
  const docs = parseInput(text)
  if (!docs.ok) return docs

  const resources = flattenItems(docs.values)
  const namespaceOf = (res: K8sObject) => res.metadata?.namespace || 'default'
  const multiple = new Set(resources.map(namespaceOf)).size > 1
  const warnings: string[] = []
  const blocks: DraftBlock[] = []
  const links: DraftLink[] = []

  type Workload = {
    key: string
    name: string
    namespace: string
    labels: Record<string, string>
  }
  const workloads: Workload[] = []
  const environments: { key: string; namespace: string; environment: Record<string, string> }[] = []
  const services: { key: string; name: string; namespace: string; selector: Record<string, string>; svcType: string }[] = []
  const ingresses: { key: string; name: string; namespace: string; backends: string[] }[] = []

  for (const res of resources) {
    const kind = typeof res.kind === 'string' ? res.kind : ''
    const name = typeof res.metadata?.name === 'string' ? res.metadata.name.trim() : ''
    if (!kind || !name) continue
    const namespace = namespaceOf(res)
    if (typeof namespace !== 'string' || !/^[a-z0-9-]+$/.test(namespace)) {
      warnings.push('Skipped a resource with an invalid namespace.')
      continue
    }
    const display = multiple ? name + '.' + namespace : name
    const key = `${kind}:${namespace}:${name}`

    const spec = (res.spec && typeof res.spec === 'object' ? res.spec : {}) as Record<string, unknown>

    if (kind === 'Deployment' || kind === 'StatefulSet' || kind === 'DaemonSet') {
      const template = (spec.template && typeof spec.template === 'object' ? spec.template : {}) as Record<string, unknown>
      const tplMeta = (template.metadata && typeof template.metadata === 'object' ? template.metadata : {}) as Record<string, unknown>
      const tplSpec = (template.spec && typeof template.spec === 'object' ? template.spec : {}) as Record<string, unknown>
      const image = firstContainerImage(tplSpec)
      const inferred = typeFromImage(image, name)
      const type = kind === 'StatefulSet' && inferred === 'service' ? 'service' : inferred
      const props: Props = {}
      const replicas = typeof spec.replicas === 'number' && spec.replicas >= 1 ? Math.floor(spec.replicas) : undefined
      if (replicas !== undefined) {
        if (type === 'database' || type === 'searchIndex') props.replicas = replicas
        else if (type === 'service' || type === 'cache' || type === 'loadBalancer') props.instances = replicas
      }
      if (kind === 'StatefulSet' && type === 'service') props.stateless = false

      blocks.push({ key, name: display, type, props })
      workloads.push({ key, name, namespace, labels: stringMap(tplMeta.labels) })
      environments.push({ key, namespace, environment: containerEnvironment(tplSpec) })
      continue
    }

    if (kind === 'CronJob' || kind === 'Job') {
      blocks.push({ key, name: display, type: 'job' })
      const jobSpec = kind === 'CronJob' ? childOf(childOf(spec, 'jobTemplate'), 'spec') : spec
      environments.push({ key, namespace, environment: containerEnvironment(childOf(childOf(jobSpec, 'template'), 'spec')) })
      continue
    }

    if (kind === 'Service') {
      const svcType = typeof spec.type === 'string' ? spec.type : 'ClusterIP'
      const selector = stringMap(spec.selector)
      services.push({ key, name, namespace, selector, svcType })
      continue
    }

    if (kind === 'Ingress') {
      const backends = ingressBackends(spec)
      ingresses.push({ key, name: display, namespace, backends })
      continue
    }
  }

  // A short DNS name and an Ingress backend resolve in the caller's namespace.
  // A qualified DNS address can explicitly name a Service in another namespace.
  const targets = new Map<string, string[]>()
  for (const svc of services) {
    const matched = matchSelector(workloads.filter(w => w.namespace === svc.namespace), svc.selector)
    const explicitDoor = svc.svcType === 'LoadBalancer' || svc.svcType === 'NodePort'
    const qualified = svc.name + '.' + svc.namespace
    if (explicitDoor || !matched.some(w => w.name === svc.name)) {
      blocks.push({ key: svc.key, name: multiple ? qualified : svc.name, type: 'loadBalancer' })
      for (const target of matched) links.push({ from: svc.key, to: target.key })
      targets.set(qualified, [svc.key])
    } else {
      targets.set(qualified, matched.map(w => w.key))
    }
  }

  for (const ing of ingresses) {
    blocks.push({ key: ing.key, name: ing.name, type: 'apiGateway' })
    for (const backendName of ing.backends) {
      const local = targets.get(backendName + '.' + ing.namespace)
      if (local) {
        for (const to of local) links.push({ from: ing.key, to })
      } else {
        const direct = workloads.find(w => w.namespace === ing.namespace && w.name === backendName)
        if (direct) links.push({ from: ing.key, to: direct.key })
        else warnings.push(`Ingress "${ing.name}": backend service "${backendName}" was not found in the file.`)
      }
    }
  }

  for (const { key, namespace, environment } of environments) {
    for (const host of addressedHosts(environment)) {
      const qualified = host.includes('.') ? host.replace(/^([^.]+\.[^.]+)\.svc(?:\.cluster\.local)?$/, '$1') : host + '.' + namespace
      for (const to of targets.get(qualified) ?? []) links.push({ from: key, to, interaction: 'unspecified' })
    }
  }

  if (blocks.length === 0) {
    return { ok: false, error: 'No Kubernetes Deployments, StatefulSets, Jobs, Services or Ingresses found.' }
  }

  return { ok: true, source: 'kubernetes', model: buildDeployedModel(blocks, links), warnings }
}

function parseInput(text: string): { ok: true; values: unknown[] } | { ok: false; error: string } {
  const trimmed = text.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      return { ok: true, values: Array.isArray(parsed) ? parsed : [parsed] }
    } catch (error) {
      return { ok: false, error: `Could not read Kubernetes JSON: ${error instanceof Error ? error.message : String(error)}` }
    }
  }
  try {
    return { ok: true, values: parseYamlDocuments(text) }
  } catch (error) {
    return { ok: false, error: `Could not read Kubernetes YAML: ${error instanceof Error ? error.message : String(error)}` }
  }
}

function flattenItems(docs: readonly unknown[]): K8sObject[] {
  const out: K8sObject[] = []
  const visit = (item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return
    const obj = item as K8sObject
    if (obj.kind === 'List' && Array.isArray(obj.items)) {
      for (const child of obj.items) visit(child)
      return
    }
    if (typeof obj.kind === 'string') out.push(obj)
  }
  for (const doc of docs) visit(doc)
  return out
}

function childOf(parent: Record<string, unknown>, field: string): Record<string, unknown> {
  const child = parent[field]
  return child && typeof child === 'object' && !Array.isArray(child) ? (child as Record<string, unknown>) : {}
}

/** Returns the settings the containers of a pod are given as plain values. One read from a Secret or a ConfigMap is left out. */
function containerEnvironment(podSpec: Record<string, unknown>): Record<string, string> {
  const environment: Record<string, string> = {}
  for (const container of Array.isArray(podSpec.containers) ? podSpec.containers : []) {
    const settings: unknown = container && typeof container === 'object' ? (container as Record<string, unknown>).env : undefined
    for (const setting of Array.isArray(settings) ? settings : []) {
      const { name, value } = (setting ?? {}) as Record<string, unknown>
      // Kept apart by position: two containers may give one name different values.
      if (typeof name === 'string' && typeof value === 'string') environment[`${Object.keys(environment).length}_${name}`] = value
    }
  }
  return environment
}

function firstContainerImage(podSpec: Record<string, unknown>): string | undefined {
  const containers = podSpec.containers
  if (!Array.isArray(containers) || containers.length === 0) return undefined
  const first = containers[0]
  if (!first || typeof first !== 'object') return undefined
  const image = (first as Record<string, unknown>).image
  return typeof image === 'string' ? image : undefined
}

function stringMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = String(v)
  }
  return out
}

function matchSelector<T extends { labels: Record<string, string> }>(workloads: readonly T[], selector: Record<string, string>): T[] {
  const entries = Object.entries(selector)
  if (entries.length === 0) return []
  return workloads.filter((w) => entries.every(([k, v]) => w.labels[k] === v))
}

function ingressBackends(spec: Record<string, unknown>): string[] {
  const names = new Set<string>()
  const addBackend = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return
    const b = raw as Record<string, unknown>
    if (typeof b.serviceName === 'string') names.add(b.serviceName)
    const svc = b.service
    if (svc && typeof svc === 'object' && typeof (svc as Record<string, unknown>).name === 'string') {
      names.add((svc as Record<string, unknown>).name as string)
    }
  }
  addBackend(spec.defaultBackend)
  if (Array.isArray(spec.rules)) {
    for (const rule of spec.rules) {
      if (!rule || typeof rule !== 'object') continue
      const http = (rule as Record<string, unknown>).http
      if (!http || typeof http !== 'object') continue
      const paths = (http as Record<string, unknown>).paths
      if (!Array.isArray(paths)) continue
      for (const path of paths) {
        if (path && typeof path === 'object') addBackend((path as Record<string, unknown>).backend)
      }
    }
  }
  return [...names]
}
