import { groupKind, isGroup } from '../../model/groups.ts'
import type { ModelNode } from '../../model/types.ts'
import type { Rule, RuleContext } from '../../rules/types.ts'

/*
 * Seven questions for the design review of a data lake. They are prompts for a conversation, not
 * requirements: each says what it noticed and what would make it stop asking.
 *
 * The questions about zones go by the zone's name, because a zone is a group whose kind is "zone"
 * and nothing else says which zone it is. The names matched are the usual ones: raw, landing,
 * bronze and staging on the way in; consumption, serving, production and gold on the way out.
 */

const SOURCES = ['sourceSystem', 'saasApplication', 'onPremisesSystem', 'eventProducer', 'fileDrop']
const STORES = ['cloudStorage', 'bigquery', 'bigtable']
const PIPELINES = ['dataflow', 'dataproc', 'bigquerySqlTransform']
const GOVERNANCE = ['knowledgeCatalog', 'iam', 'keyManagement', 'monitoringLogging']

const RAW = /raw|landing|bronze|staging/i
const SERVED = /consum|serving|production|\bprod\b|gold/i

/** What the helpers below read of a rule's context. */
type Context = Pick<RuleContext, 'nodes' | 'edges' | 'propsOf' | 'isA'>

/** The block with this id. */
const blockOf = (context: Context, id: string | undefined): ModelNode | undefined =>
  id === undefined ? undefined : context.nodes.find((node) => node.id === id)

/** True when the block is one of these types, or a special kind of one. */
const isAnyOf = (context: Context, node: ModelNode | undefined, types: readonly string[]): boolean =>
  node !== undefined && types.some((type) => context.isA(node, type))

/** The zone a block sits directly inside, when its name says it is that kind of zone. */
function zoneNamed(context: Context, id: string, names: RegExp): ModelNode | undefined {
  const zone = blockOf(context, blockOf(context, id)?.parent)
  return zone && isGroup(zone) && groupKind(zone) === 'zone' && names.test(zone.name) ? zone : undefined
}

/** True when a connection joins this block to one of these types, in either direction. */
const joinedTo = (context: Context, id: string, types: readonly string[]): boolean =>
  context.edges.some((edge) => {
    const other = edge.from === id ? edge.to : edge.to === id ? edge.from : undefined
    return isAnyOf(context, blockOf(context, other), types)
  })

/** Whether a property says something: present, and neither null nor empty text. */
const says = (value: unknown): boolean => value !== undefined && value !== null && value !== ''

export const rules: readonly Rule[] = [
  {
    id: 'dl-storage-keys-with-platform',
    severity: 'warn',
    question: 'What protects this data if the storage itself is reached?',
    why: 'The keys that unlock this store are held by the platform, and no key management is joined to it. Anyone who obtains access to the store reads the data.',
    suggestion: 'Hold the keys yourself with Cloud KMS and join it to this store, or note why platform-held keys are enough here.',
    ref: 'Cloud KMS: customer-managed encryption keys (confirm the current guidance before a talk)',
    evaluate: (context) =>
      context.raise(
        context.nodes.filter(
          (node) => isAnyOf(context, node, STORES) && context.propsOf(node).encryption === 'googleManaged' && !joinedTo(context, node.id, ['keyManagement']),
        ),
      ),
  },
  {
    id: 'dl-pipeline-without-orchestrator',
    severity: 'warn',
    question: 'What starts this pipeline, and who notices when it stops?',
    why: 'Nothing in the diagram starts or watches this pipeline. A batch job nobody schedules never runs, and one nobody watches stops without anyone knowing.',
    suggestion: 'Join Cloud Composer or Cloud Scheduler to it. A streaming pipeline is taken care of by what feeds it, such as Pub/Sub.',
    ref: 'Cloud Composer and Cloud Scheduler documentation (confirm before a talk)',
    evaluate: (context) =>
      context.raise(
        context.nodes.filter((node) => {
          if (!isAnyOf(context, node, PIPELINES)) return false
          const fedAsStream = context.propsOf(node).mode === 'streaming'
          // A streaming pipeline is started by its first event, so what feeds it counts as its starting point.
          const starters = fedAsStream ? ['cloudComposer', 'cloudScheduler', 'pubsub'] : ['cloudComposer', 'cloudScheduler']
          return !context.incomingTo(node.id).some((edge) => isAnyOf(context, blockOf(context, edge.from), starters))
        }),
      ),
  },
  {
    id: 'dl-raw-zone-without-retention',
    severity: 'warn',
    question: 'How long is raw data kept here?',
    why: 'This zone takes data in as it arrives and has no retention period. Data kept without a limit keeps its cost and its exposure, and raw data is usually the least protected.',
    suggestion: 'Set a retention period in days on the zone, or say in its notes why raw data is kept for good.',
    evaluate: (context) =>
      context.raise(
        context.nodes.filter(
          (node) => isGroup(node) && groupKind(node) === 'zone' && RAW.test(node.name) && !says(context.propsOf(node).retentionDays),
        ),
      ),
  },
  {
    id: 'dl-raw-straight-to-consumption',
    severity: 'warn',
    question: 'Where is the quality of this data checked?',
    why: 'Data goes from a zone that takes it in as it arrived to a zone that serves it, and nothing between them is recorded as checking it.',
    suggestion: 'Put a curated step between the two, or a quality check in Knowledge Catalog, before the data is served.',
    evaluate: (context) =>
      context.raise(
        context.edges.filter((edge) => zoneNamed(context, edge.from, RAW) !== undefined && zoneNamed(context, edge.to, SERVED) !== undefined),
      ),
  },
  {
    id: 'dl-source-without-owner',
    severity: 'warn',
    question: 'Who owns this data?',
    why: 'This source feeds the lake and no owner is noted. When a schema changes or a feed stops, nobody knows whom to ask.',
    suggestion: 'Name the team or person answerable for this source.',
    evaluate: (context) =>
      context.raise(
        context.nodes.filter(
          (node) => isAnyOf(context, node, SOURCES) && context.outgoingFrom(node.id).length > 0 && !says(context.propsOf(node).owner),
        ),
      ),
  },
  {
    id: 'dl-no-governance',
    severity: 'info',
    question: 'How are discovery, lineage and access managed for this lake?',
    why: 'The diagram has blocks of the data lake pack and nothing for governance. Without it, nobody can say where a table came from or who may read it.',
    suggestion: 'Add IAM for access, Knowledge Catalog for discovery and lineage, and Monitoring and Logging for what breaks.',
    evaluate: (context) => {
      const ours = context.nodes.filter((node) => isAnyOf(context, node, [...SOURCES, ...STORES, ...PIPELINES, ...GOVERNANCE]))
      // There is nothing to govern until there is a lake: one or two blocks are left alone.
      if (ours.length < 3 || ours.some((node) => isAnyOf(context, node, GOVERNANCE))) return []
      // The question is asked of the lake itself when there is one, and otherwise of the first of its blocks.
      const lake = context.nodes.find((node) => isGroup(node) && (groupKind(node) === 'project' || groupKind(node) === 'zone'))
      return context.raise([lake ?? ours[0]!])
    },
  },
  {
    id: 'dl-streaming-without-dead-letter',
    severity: 'warn',
    question: 'Where do events go when processing breaks?',
    why: 'Events leave this Pub/Sub topic for a pipeline, and nothing catches the ones that cannot be processed. They are delivered again and again until their retention runs out, and then they are gone.',
    suggestion: 'Switch on a dead-letter topic, and say who watches it.',
    ref: 'Pub/Sub: dead-letter topics and message retention (confirm before a talk)',
    evaluate: (context) =>
      context.raise(
        context.nodes.filter(
          (node) => isAnyOf(context, node, ['pubsub']) && context.propsOf(node).deadLetter !== true && joinedTo(context, node.id, PIPELINES),
        ),
      ),
  },
]
