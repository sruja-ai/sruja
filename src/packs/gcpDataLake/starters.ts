import type { Layer, Props } from '../../model/types.ts'
import type { Starter, Suggestion } from '../types.ts'

/*
 * What the pack offers beyond its blocks: the layers a lake is usually drawn in, what tends to come
 * after what, and a piece to drop in whole.
 */

/** The stages of a lake from left to right, then the governance band that runs across all of them. */
export const layers: readonly Layer[] = [
  { id: 'sources', name: 'Sources', order: 0, orientation: 'column' },
  { id: 'ingestion', name: 'Ingestion', order: 1, orientation: 'column' },
  { id: 'storage', name: 'Storage', order: 2, orientation: 'column' },
  { id: 'processing', name: 'Processing', order: 3, orientation: 'column' },
  { id: 'serving', name: 'Serving', order: 4, orientation: 'column' },
  { id: 'governance', name: 'Governance and security', order: 5, orientation: 'row' },
]

/** What usually comes next, with the likeliest first among those that share a weight. */
export const suggestions: readonly Suggestion[] = [
  // What brings data in from a source.
  { from: '#source', to: 'datastream', weight: 3, reason: 'Datastream reads the changes made to a database.' },
  { from: '#source', to: 'pubsub', weight: 2, reason: 'Pub/Sub receives events as they happen.' },
  { from: '#source', to: 'storageTransferService', weight: 2, reason: 'Storage Transfer Service brings files over on a schedule.' },
  { from: 'onPremisesSystem', to: 'datastream', weight: 3, reason: 'Change data capture reads a database without loading it.' },
  { from: 'eventProducer', to: 'pubsub', weight: 4, reason: 'Events are published to a topic.' },
  { from: 'fileDrop', to: 'storageTransferService', weight: 3, reason: 'Files arrive by transfer.' },
  { from: 'datastream', to: 'cloudStorage', weight: 3, reason: 'Change data lands in the raw zone.' },
  { from: 'storageTransferService', to: 'cloudStorage', weight: 3, reason: 'Transferred files land in the raw zone.' },
  // Events in motion.
  { from: 'pubsub', to: 'dataflow', weight: 4, reason: 'Dataflow processes the events.' },
  { from: 'dataflow', to: 'cloudStorage', weight: 3, reason: 'Dataflow writes its results to the lake.' },
  { from: 'dataflow', to: 'bigquery', weight: 3, reason: 'Dataflow writes its results to the warehouse.' },
  // Working on what is stored.
  { from: 'cloudStorage', to: 'dataflow', weight: 3, reason: 'Dataflow transforms what is stored.' },
  { from: 'cloudStorage', to: 'bigquery', weight: 3, reason: 'BigQuery queries the files where they lie.' },
  { from: 'cloudStorage', to: 'dataproc', weight: 2, reason: 'Dataproc runs Spark jobs over the files.' },
  { from: 'bigquery', to: 'looker', weight: 3, reason: 'Looker builds dashboards over the warehouse.' },
  { from: 'bigquery', to: 'bigquerySqlTransform', weight: 2, reason: 'SQL reshapes the data inside the warehouse.' },
  { from: 'bigquery', to: 'notebook', weight: 2, reason: 'A notebook explores and models the data.' },
  { from: 'bigquery', to: 'vertexAi', weight: 2, reason: 'Vertex AI trains models on the data.' },
  { from: 'bigquery', to: 'apiApplication', weight: 1, reason: 'An API serves the data downstream.' },
  { from: 'bigtable', to: 'apiApplication', weight: 2, reason: 'An application reads the store with low latency.' },
  // What starts and watches.
  { from: 'cloudComposer', to: 'dataflow', weight: 3, reason: 'Composer runs the pipeline on a schedule.' },
  { from: 'cloudComposer', to: 'dataproc', weight: 3, reason: 'Composer runs the Spark jobs.' },
  { from: 'cloudComposer', to: 'bigquerySqlTransform', weight: 3, reason: 'Composer runs the SQL on a schedule.' },
  { from: 'cloudScheduler', to: 'storageTransferService', weight: 2, reason: 'Scheduler starts the transfer at its time.' },
  { from: 'cloudScheduler', to: 'bigquerySqlTransform', weight: 2, reason: 'Scheduler runs the SQL at its time.' },
  { from: '#pipeline', to: 'monitoringLogging', weight: 1, reason: 'Someone is told when the pipeline stops.' },
  { from: '#pipeline', to: 'knowledgeCatalog', weight: 1, reason: 'Its lineage is recorded with the rest.' },
  // Protecting what is stored.
  { from: '#stores-data', to: 'iam', weight: 2, reason: 'IAM decides who and what may read this store.' },
  { from: '#stores-data', to: 'keyManagement', weight: 2, reason: 'Cloud KMS holds the keys that unlock the data.' },
]

const zone = (id: string, name: string, parent: string): { id: string; type: 'group'; name: string; props: Props; parent: string } => ({
  id,
  type: 'group',
  name,
  props: { kind: 'zone' },
  parent,
})

/** Pieces to drop in whole. */
export const starters: readonly Starter[] = [
  {
    id: 'lake-with-three-zones',
    name: 'Data lake with three zones',
    description: 'A lake project holding a raw zone, a curated zone and a consumption zone.',
    diagram: {
      nodes: [
        { id: 'grp-lake', type: 'group', name: 'Data lake', props: { kind: 'project' } },
        zone('grp-raw', 'Raw zone', 'grp-lake'),
        zone('grp-curated', 'Curated zone', 'grp-lake'),
        zone('grp-consumption', 'Consumption zone', 'grp-lake'),
      ],
      edges: [],
      layout: {
        'grp-lake': { x: 0, y: 0, w: 400, h: 620 },
        'grp-raw': { x: 40, y: 60, w: 320, h: 160 },
        'grp-curated': { x: 40, y: 240, w: 320, h: 160 },
        'grp-consumption': { x: 40, y: 420, w: 320, h: 160 },
      },
    },
  },
]
