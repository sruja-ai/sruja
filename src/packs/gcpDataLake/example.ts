import type { Flow, Model, ModelEdge, ModelNode, Props } from '../../model/types.ts'
import { core } from '../core/manifest.ts'
import type { Example } from '../types.ts'
import { layers } from './starters.ts'

/*
 * The sample: a lake that takes change data, files and events, keeps them in three zones, serves
 * them from a warehouse, and has governance across the top. It is drawn in the pack's own layers,
 * and a few things are left undecided on purpose, so that its review has questions to show.
 *
 * It is laid out to be read at a glance. Each layer is a column, and the blocks of a column are
 * one width. The steps of the main path each have a row of their own, so that a line between two
 * of them is straight, and a line that has to turn does so once, in the gap between two columns.
 * No line crosses another, and none goes over a block. Governance is a band with no lines into
 * it: it covers everything, and a line to each block would be the busiest thing on the canvas.
 */

/** How tall a block is with its name on one line, with a summary of two lines under it, and the warehouse, which five connections attach to. */
const ONE_LINE = 64
const TWO_LINES = 80
const THREE_LINES = 94
const WAREHOUSE = 120

/** How far apart two rows are: a block, and the room below it. */
const ROW_STEP = 112

/** How wide the blocks of a column are. What is served is a little narrower, so that it takes no more room than it needs. */
const WIDTH = { sources: 230, others: 240, serving: 210 } as const

type GroupKind = 'zone' | 'project'

const group = (id: string, name: string, kind: GroupKind, layer: string, parent?: string, props: Props = {}): ModelNode => ({
  id,
  type: 'group',
  name,
  layer,
  props: { kind, ...props },
  ...(parent ? { parent } : {}),
})

const block = (id: string, type: string, name: string, layer: string, parent?: string, props: Props = {}): ModelNode => ({
  id,
  type,
  name,
  layer,
  props,
  ...(parent ? { parent } : {}),
})

/** A connection. Data in a lake moves without anyone waiting for it, so none of these is a call. */
const link = (id: string, from: string, to: string, label = '', extra: Pick<ModelEdge, 'label' | 'line'> = {}): ModelEdge => ({
  id,
  from,
  to,
  props: { call: 'async' },
  ...(label ? { label } : {}),
  ...extra,
})

/** Something whose top-left corner is given: a group, or a block inside one, which sits relative to its group. */
type Framed = readonly [node: ModelNode, x: number, y: number, w: number, h: number]

/** A block on its own on the canvas: where its left edge is, the line through the middle of its row, how wide and how tall it is. */
type Placed = readonly [node: ModelNode, x: number, row: number, w: number, h: number]

/** Puts blocks in a column: all of one width, with the middle of their text on the row each is given. */
function column(x: number, w: number) {
  return (node: ModelNode, row: number, h: number = ONE_LINE): Placed => [node, x, row, w, h]
}

// The columns, from left to right: each is where the blocks of its layer start. The room between two columns is where a line turns.
const COLUMN = { sources: 0, ingestion: 350, lake: 710, processing: 1190, serving: 1550 } as const

// The rows, each a line through the middle of the blocks on it. The lake has a row for each of its zones, 168 apart, and the blocks joined
// to a zone sit on that zone's row. Above the lake is the path of an event, below the first zone is where the files come in, and at the very
// top is governance.
const ROW = { governance: 32, streaming: 164, changeData: 288, raw: 404, files: 516, curated: 572, warehouse: 760 } as const

// The lake and its three zones: raw keeps what arrived, curated what was cleaned, consumption what is served. Each zone has its block 52
// below its title and 30 in from either side, and 20 below it; the lake has 24 around the zones and 16 between them. So the middle of the
// block in a zone is on the row of that zone.
const framed: Framed[] = [
  [group('lake', 'Data lake', 'project', 'storage'), COLUMN.lake, 288, 360, 576],
  [group('zone-raw', 'Raw zone', 'zone', 'storage', 'lake', { owner: 'Data platform', classification: 'internal' }), 30, 24, 300, 152],
  [group('zone-curated', 'Curated zone', 'zone', 'storage', 'lake', { owner: 'Data platform', classification: 'confidential', retentionDays: 365 }), 30, 192, 300, 152],
  [group('zone-consumption', 'Consumption zone', 'zone', 'storage', 'lake', { owner: 'Analytics', classification: 'restricted' }), 30, 360, 300, 192],
  [block('cs-raw', 'cloudStorage', 'Raw bucket', 'storage', 'zone-raw', { location: 'us-central1' }), 30, 52, 240, TWO_LINES],
  [block('cs-curated', 'cloudStorage', 'Curated bucket', 'storage', 'zone-curated', { location: 'us-central1', storageClass: 'Nearline' }), 30, 52, 240, TWO_LINES],
  [
    block('bq', 'bigquery', 'Analytics warehouse', 'storage', 'zone-consumption', {
      location: 'EU',
      dataset: 'analytics',
      partitioning: true,
      encryption: 'customerManaged',
    }),
    30,
    52,
    240,
    WAREHOUSE,
  ],
]

const inSources = column(COLUMN.sources, WIDTH.sources)
const inIngestion = column(COLUMN.ingestion, WIDTH.others)
const inProcessing = column(COLUMN.processing, WIDTH.others)
const inServing = column(COLUMN.serving, WIDTH.serving)

/** The rows of what the warehouse serves: one either side of its own row, and two further down, so that their lines fan out. */
const serving = [ROW.warehouse - 56, ROW.warehouse + 56, ROW.warehouse + 168, ROW.warehouse + 280] as const

const placed: Placed[] = [
  // Where the data comes from. The sources of files are stacked on the rows around the service that collects them, so that their lines run
  // together into it; the other two sit on the row of what they feed.
  inSources(block('src-clicks', 'eventProducer', 'Clickstream', 'sources', undefined, { kind: 'application', owner: 'Growth team' }), ROW.streaming),
  inSources(block('src-orders', 'sourceSystem', 'Orders database', 'sources', undefined, { kind: 'database', owner: 'Payments team' }), ROW.changeData),
  inSources(block('src-crm', 'saasApplication', 'CRM', 'sources', undefined, { vendor: 'Salesforce', owner: 'Sales ops' }), ROW.files - ROW_STEP),
  inSources(block('src-partners', 'fileDrop', 'Partner files', 'sources', undefined, { format: 'CSV', frequency: 'daily', owner: 'Partner team' }), ROW.files),
  inSources(block('src-erp', 'onPremisesSystem', 'Legacy ERP', 'sources', undefined, { networkLink: 'Interconnect' }), ROW.files + ROW_STEP),

  // How it gets in.
  inIngestion(block('pubsub', 'pubsub', 'Pub/Sub: events', 'ingestion'), ROW.streaming, TWO_LINES),
  inIngestion(block('datastream', 'datastream', 'Datastream', 'ingestion', undefined, { sourceType: 'PostgreSQL' }), ROW.changeData),
  inIngestion(block('sts', 'storageTransferService', 'Storage Transfer Service', 'ingestion', undefined, { schedule: 'nightly at 2am' }), ROW.files),

  // What is done to it, and what starts the batch work. The path through the lake turns once between each two zones: the line from a zone
  // to the block that works on it is straight, and the one back into the next zone turns down into it.
  inProcessing(block('df-stream', 'dataflow', 'Dataflow: clean events', 'processing', undefined, { mode: 'streaming' }), ROW.streaming, THREE_LINES),
  inProcessing(block('composer', 'cloudComposer', 'Cloud Composer', 'processing'), ROW.changeData),
  inProcessing(block('dp-spark', 'dataproc', 'Dataproc: Spark jobs', 'processing'), ROW.raw, TWO_LINES),
  inProcessing(block('sql', 'bigquerySqlTransform', 'BigQuery SQL transform', 'processing', undefined, { schedule: 'daily at 6am' }), ROW.curated),

  // Who uses it.
  inServing(block('looker', 'looker', 'Looker', 'serving'), serving[0]),
  inServing(block('notebook', 'notebook', 'Vertex AI Workbench', 'serving'), serving[1]),
  inServing(block('vertex', 'vertexAi', 'Vertex AI', 'serving', undefined, { model: 'demand forecast' }), serving[2]),
  inServing(block('api', 'apiApplication', 'Data API', 'serving', undefined, { instances: 2 }), serving[3], TWO_LINES),

  // Across everything: four blocks spread over the width of the diagram, with 40 to spare at the right.
  ...[0, 500, 1000, 1500].map((x, at) =>
    column(x, WIDTH.others)(
      [
        block('iam', 'iam', 'IAM', 'governance', undefined, { roles: 'bigquery.dataViewer', serviceAccounts: 'pipeline-runner' }),
        block('kms', 'keyManagement', 'Cloud KMS', 'governance'),
        block('monitoring', 'monitoringLogging', 'Monitoring and Logging', 'governance', undefined, { alerting: true, auditLogs: true }),
        block('catalog', 'knowledgeCatalog', 'Knowledge Catalog', 'governance'),
      ][at]!,
      ROW.governance,
    ),
  ),
]

function laidOut(): Pick<Model, 'nodes' | 'layout'> {
  return {
    nodes: [...framed, ...placed].map(([node]) => node),
    // A block on its own sits with the middle of its text on its row, so that blocks of different heights on the same row are joined by a straight line.
    layout: Object.fromEntries([
      ...framed.map(([node, x, y, w, h]) => [node.id, { x, y, w, h }]),
      ...placed.map(([node, x, row, w, h]) => [node.id, { x, y: row - h / 2, w, h }]),
    ]),
  }
}

// A line that runs straight from one block to another, across a gap, however far apart their rows are. It is for the lines that fan out of one
// block into several, which read better as a fan than as a line that turns for each of them.
const DIRECT = { line: 'straight' } as const

const connections: ModelEdge[] = [
  link('e1', 'src-orders', 'datastream', 'CDC'),
  link('e2', 'datastream', 'cs-raw', 'change data'),
  link('e3', 'src-crm', 'sts', 'exports', DIRECT),
  link('e4', 'src-erp', 'sts', 'nightly files', DIRECT),
  link('e5', 'src-partners', 'sts', 'files', DIRECT),
  link('e6', 'sts', 'cs-raw', 'batch'),
  link('e7', 'src-clicks', 'pubsub', 'events'),
  link('e8', 'pubsub', 'df-stream', 'stream'),
  link('e9', 'df-stream', 'cs-raw'),
  link('e10', 'cs-raw', 'dp-spark'),
  link('e11', 'dp-spark', 'cs-curated', 'write'),
  link('e12', 'cs-curated', 'sql', 'load'),
  link('e13', 'sql', 'bq', 'model'),
  link('e14', 'composer', 'dp-spark', 'orchestrates'),
  link('e15', 'bq', 'looker', 'SQL', DIRECT),
  link('e16', 'bq', 'notebook', '', DIRECT),
  link('e17', 'bq', 'vertex', 'training data', DIRECT),
  link('e18', 'bq', 'api', '', DIRECT),
]

/*
 * Five short stories for a non-technical audience, three to eight steps each. The fourth is a
 * variant of the first: it plays the same steps up to the one where Dataflow takes the event, then
 * shows what happens when Dataflow is down.
 */
const flows: Flow[] = [
  {
    id: 'lake-event',
    name: 'A new event arrives',
    steps: [
      { id: 'ev1', type: 'intro', caption: 'Someone uses the app, and it emits an event.', nodes: ['src-clicks'] },
      { id: 'ev2', type: 'message', caption: 'The app sends the event to Pub/Sub.', edge: 'e7' },
      { id: 'ev3', type: 'message', caption: 'Pub/Sub hands the event to Dataflow.', edge: 'e8' },
      { id: 'ev4', type: 'message', caption: 'Dataflow cleans the event and writes it to the raw zone.', edge: 'e9' },
      { id: 'ev5', type: 'message', caption: 'A Spark job reads the raw events.', edge: 'e10' },
      { id: 'ev6', type: 'message', caption: 'It writes the cleaned data to the curated zone.', edge: 'e11' },
      { id: 'ev7', type: 'message', caption: 'A SQL job loads the curated data.', edge: 'e12' },
      { id: 'ev8', type: 'message', caption: 'It models the data into the warehouse, ready to be asked about.', edge: 'e13' },
    ],
  },
  {
    id: 'lake-nightly',
    name: 'Nightly batch load',
    steps: [
      { id: 'n1', type: 'intro', caption: 'Every night at two, the files of the day are loaded.', nodes: ['sts', 'composer'] },
      { id: 'n2', type: 'message', caption: 'The CRM exports its files.', edge: 'e3' },
      { id: 'n3', type: 'message', caption: 'Storage Transfer Service collects the nightly files from the legacy ERP.', edge: 'e4' },
      { id: 'n4', type: 'message', caption: 'They land in the raw zone, exactly as they arrived.', edge: 'e6' },
      { id: 'n5', type: 'message', caption: 'Cloud Composer starts the Spark job.', edge: 'e14' },
      { id: 'n6', type: 'message', caption: 'The job cleans the data and writes it to the curated zone.', edge: 'e11' },
      { id: 'n7', type: 'message', caption: 'A SQL job models it into the warehouse.', edge: 'e13' },
    ],
  },
  {
    id: 'lake-analyst',
    name: 'An analyst asks a question',
    steps: [
      { id: 'a1', type: 'intro', caption: 'An analyst opens a dashboard to see the sales of last week.', nodes: ['looker'] },
      { id: 'a2', type: 'response', caption: 'Looker asks BigQuery for the numbers.', edge: 'e15' },
      { id: 'a3', type: 'process', caption: 'BigQuery asks IAM whether the analyst may read the table.', nodes: ['bq', 'iam'] },
      { id: 'a4', type: 'message', caption: 'IAM answers: this analyst may.', nodes: ['bq', 'iam'] },
      { id: 'a5', type: 'message', caption: 'BigQuery sends the rows back to the dashboard.', edge: 'e15' },
    ],
  },
  {
    id: 'lake-stopped',
    name: 'When the pipeline stops',
    base: 'lake-event',
    branchAfter: 'ev3',
    steps: [
      { id: 'f1', type: 'timeout', caption: 'Dataflow breaks down, so the events cannot be cleaned.', edge: 'e9', failedNodes: ['df-stream'] },
      { id: 'f2', type: 'process', caption: 'Monitoring raises an alert: the pipeline has stopped.', nodes: ['monitoring'] },
      { id: 'f3', type: 'note', caption: 'The events wait in Pub/Sub, ready to be processed again once Dataflow is back.', nodes: ['pubsub'] },
    ],
  },
  {
    id: 'lake-access',
    name: 'Who can see what',
    steps: [
      { id: 'w1', type: 'intro', caption: 'A service asks for customer data through the Data API.', nodes: ['api'] },
      { id: 'w2', type: 'response', caption: 'The API asks BigQuery for the customer table, which is restricted.', edge: 'e18' },
      { id: 'w3', type: 'process', caption: 'BigQuery asks IAM who may read it.', nodes: ['bq', 'iam'] },
      { id: 'w4', type: 'message', caption: 'IAM answers. For this service, the answer is no.', nodes: ['bq', 'iam'] },
      { id: 'w5', type: 'message', caption: 'BigQuery says so, and sends nothing.', edge: 'e18' },
    ],
  },
]

export const dataLakeExample: Example = {
  id: 'gcp-data-lake',
  name: 'GCP data lake',
  description: 'Sources on the left, three zones in the middle, serving on the right, and governance across the top.',
  // The example is a file like any other: it lists the packs it was drawn with, core first.
  model: {
    version: 1,
    ...laidOut(),
    edges: connections,
    dismissed: [],
    packs: [{ id: core.id, version: core.version }, { id: 'gcp-data-lake', version: '0.1.0' }],
    layers: [...layers],
    flows,
  },
}
