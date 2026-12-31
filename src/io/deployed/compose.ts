import type { Props } from '../../model/types.ts'
import { buildDeployedModel, typeFromImage } from './shared.ts'
import type { DeployedReadResult, DraftBlock, DraftLink } from './shared.ts'
import { servicesAddressedIn } from './serviceAddresses.ts'
import { parseYaml } from './yaml.ts'

/**
 * Reads a `docker-compose.yml` file in the browser (spec 19, N.6):
 * services become blocks (recognising common stores, caches, queues and proxies by image),
 * `deploy.replicas` / `scale` sets instance or replica counts, and `depends_on` becomes connections,
 * as does the address of another service in `environment`.
 */
export function readCompose(text: string): DeployedReadResult {
  let parsed: unknown
  try {
    parsed = parseYaml(text)
  } catch (error) {
    return { ok: false, error: `Could not read docker-compose YAML: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'The file does not look like a docker-compose file.' }
  }

  const root = parsed as Record<string, unknown>
  const rawServices = root.services
  if (!rawServices || typeof rawServices !== 'object' || Array.isArray(rawServices)) {
    return { ok: false, error: 'No "services" section found in the docker-compose file.' }
  }

  const warnings: string[] = []
  const blocks: DraftBlock[] = []
  const links: DraftLink[] = []
  const entries = Object.entries(rawServices as Record<string, unknown>)
  const knownServices = new Map(entries.map(([name]) => [name, undefined]))

  for (const [name, raw] of entries) {
    const svc = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const image = typeof svc.image === 'string' ? svc.image : undefined
    const type = typeFromImage(image, name)
    const props: Props = {}

    const replicas = readReplicas(svc)
    if (replicas !== undefined) {
      if (type === 'database' || type === 'searchIndex') props.replicas = replicas
      else if (type === 'service' || type === 'cache' || type === 'loadBalancer') props.instances = replicas
    }

    blocks.push({ key: name, name, type, props })

    for (const dep of readDependsOn(svc.depends_on)) {
      if (knownServices.has(dep)) {
        links.push({ from: name, to: dep, interaction: 'unspecified' })
      } else {
        warnings.push(`${name}: depends_on "${dep}" is not listed under services.`)
      }
    }
    for (const addressed of servicesAddressedIn(readEnvironment(svc.environment), knownServices)) {
      links.push({ from: name, to: addressed, interaction: 'unspecified' })
    }
  }

  if (blocks.length === 0) {
    return { ok: false, error: 'No services found in the docker-compose file.' }
  }

  return { ok: true, source: 'compose', model: buildDeployedModel(blocks, links), warnings }
}

function readReplicas(svc: Record<string, unknown>): number | undefined {
  if (typeof svc.scale === 'number' && svc.scale >= 1) return Math.floor(svc.scale)
  const deploy = svc.deploy
  if (deploy && typeof deploy === 'object' && !Array.isArray(deploy)) {
    const replicas = (deploy as Record<string, unknown>).replicas
    if (typeof replicas === 'number' && replicas >= 1) return Math.floor(replicas)
  }
  return undefined
}

/** Reads `environment` in both its forms: a map, and a list of `NAME=value`. */
export function readEnvironment(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {}
  const pairs = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string' && item.includes('=')).map((item) => [item.slice(0, item.indexOf('=')), item.slice(item.indexOf('=') + 1)])
    : Object.entries(raw)
  return Object.fromEntries(pairs.filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
}

function readDependsOn(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
  }
  if (raw && typeof raw === 'object') {
    return Object.keys(raw as Record<string, unknown>)
  }
  return []
}
