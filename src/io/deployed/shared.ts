import { DEPLOYED_SOURCE } from '../../model/evidence.ts'
import { coreRef, defaultConnectionProps, idPrefix } from '../../model/defaults.ts'
import type { Interaction } from '../../model/connections.ts'
import { withCall } from '../../model/connections.ts'
import { sizeFor } from '../../model/blockText.ts'
import { blockSummary } from '../../model/summary.ts'
import type { EvidenceRecord, Layout, Model, ModelEdge, ModelNode, PackRef, Props } from '../../model/types.ts'
import type { PackManifest } from '../../packs/types.ts'
import { core } from '../../packs/core/manifest.ts'

export type DeployedSource = 'compose' | 'kubernetes' | 'terraform'

export type DeployedReadResult =
  | { ok: true; source: DeployedSource; model: Model; warnings: string[] }
  | { ok: false; error: string }

/** Classifies a container image (e.g. `postgres:16`, `redis:7-alpine`, `rabbitmq:3-management`) into a core block type. */
export function typeFromImage(image: string | undefined, serviceName = ''): string {
  const hay = `${image ?? ''} ${serviceName}`.toLowerCase()
  if (/\b(redis|valkey|memcached|dragonfly)\b/.test(hay)) return 'cache'
  if (/\b(elasticsearch|opensearch|meilisearch|typesense|solr)\b/.test(hay)) return 'searchIndex'
  if (/\b(postgres|postgresql|mysql|mariadb|mongo|mongodb|cockroach|cockroachdb|sqlite|neo4j|clickhouse|cassandra|influxdb|timescaledb|dynamodb)\b/.test(hay)) {
    return 'database'
  }
  if (/\b(rabbitmq|kafka|redpanda|nats|activemq|pulsar|mosquitto|zookeeper)\b/.test(hay)) return 'queue'
  if (/\b(minio|localstack|garage|ceph)\b/.test(hay)) return 'fileStore'
  if (/\b(nginx|traefik|caddy|haproxy|envoy|kong)\b/.test(hay)) return 'loadBalancer'
  return 'service'
}

/** Picks a default connection interaction from the kind of target block. */
export function interactionTo(targetType: string): Interaction | undefined {
  switch (targetType) {
    case 'database':
    case 'sqlDb':
    case 'postgres':
    case 'cosmos':
    case 'rds':
    case 'aurora':
    case 'dynamodb':
    case 'bigquery':
    case 'bigtable':
      return 'read-write'
    case 'cache':
    case 'elasticache':
    case 'redis':
    case 'searchIndex':
      return 'reads'
    case 'queue':
    case 'sqs':
    case 'sns':
    case 'eventbridge':
    case 'serviceBus':
    case 'eventHubs':
    case 'storageQueues':
    case 'pubsub':
    case 'eventLog':
      return 'sends'
    case 'fileStore':
    case 's3':
    case 'efs':
    case 'blob':
    case 'files':
    case 'cloudStorage':
      return 'writes'
    default:
      return undefined
  }
}

export type DraftBlock = {
  key: string
  name: string
  type: string
  props?: Props
}

export type DraftLink = {
  from: string
  to: string
  interaction?: Interaction
}

/** Builds a valid Model (with grid-positioned layout ready for tidy or diff) from extracted blocks and links. */
export function buildDeployedModel(
  blocks: readonly DraftBlock[],
  links: readonly DraftLink[],
  packs: readonly PackManifest[] = [core],
): Model {
  const packRefs: PackRef[] = packs.map((pack) => (pack.id === core.id ? coreRef({ packs: [] }) : { id: pack.id, version: pack.version }))
  const nodes: ModelNode[] = []
  const layout: Record<string, Layout> = {}
  const keyToId = new Map<string, string>()

  const taken = new Set<string>()
  const allocId = (prefix: string) => {
    for (let n = 1; ; n++) {
      const candidate = `${prefix}${n}`
      if (!taken.has(candidate)) {
        taken.add(candidate)
        return candidate
      }
    }
  }

  const cols = Math.max(1, Math.ceil(Math.sqrt(blocks.length)))
  blocks.forEach((draft, index) => {
    const id = allocId(idPrefix(packs, draft.type))
    keyToId.set(draft.key, id)
    // Only what the file says is stored. Anything else stays unknown rather than taking a default.
    const props = draft.props ?? {}
    const evidence: EvidenceRecord = { '': { origin: 'imported', tool: DEPLOYED_SOURCE } }
    const node: ModelNode = { id, type: draft.type, name: draft.name, props, evidence }
    nodes.push(node)
    const size = sizeFor(draft.name, blockSummary(packs, draft.type, props, evidence))
    const col = index % cols
    const row = Math.floor(index / cols)
    layout[id] = { x: 40 + col * 260, y: 40 + row * 140, w: size.w, h: size.h }
  })

  const edges: ModelEdge[] = []
  const seenPairs = new Set<string>()
  const baseEdgeProps = defaultConnectionProps(packs)
  for (const link of links) {
    const from = keyToId.get(link.from)
    const to = keyToId.get(link.to)
    if (!from || !to || from === to) continue
    const pair = `${from}->${to}`
    if (seenPairs.has(pair)) continue
    seenPairs.add(pair)
    const targetNode = nodes.find((n) => n.id === to)
    const interaction = link.interaction ?? (targetNode ? interactionTo(targetNode.type) : undefined)
    const props = interaction ? withCall({ ...baseEdgeProps, interaction }) : { ...baseEdgeProps }
    edges.push({ id: allocId('e'), from, to, props })
  }

  return {
    version: 1,
    nodes,
    edges,
    layout,
    dismissed: [],
    packs: packRefs,
  }
}
