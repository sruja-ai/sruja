import type { LucideIcon } from 'lucide-react'
import { icons } from '../canvas/iconSet.ts'
import { GENERAL_KIND } from '../packs/generalKind.ts'
import { typeLabel } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'

/** The id a block type gets from its name, read like the packs' own: "Payment service" is paymentService. */
export function typeIdOf(name: string): string {
  const words = name.trim().split(/\s+/)
  const first = (words[0] ?? '').toLowerCase()
  const rest = words.slice(1).map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
  return (first + rest.join('')).replace(/[^a-zA-Z0-9]/g, '') || 'custom'
}

/**
 * `base`, or the first of base2, base3 and so on that nothing in `taken` has: two types cannot share an id, and
 * neither can two properties of a type or two options of a choice. A name in a script with no Latin letters all
 * reads as "custom", so the number is what tells those apart.
 */
export function freeId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base
  let number = 2
  while (taken.has(`${base}${number}`)) number++
  return `${base}${number}`
}

/** The core kinds a block type can extend, with the default category and colour. */
export const EXTENDABLE_KINDS: readonly { type: string; label: string; category: string; colour: string }[] = [
  { type: 'service', label: 'Service', category: 'Compute', colour: '#4F6BED' },
  { type: 'job', label: 'Job', category: 'Compute', colour: '#A21CAF' },
  { type: 'database', label: 'Database', category: 'Data', colour: '#0E9F8A' },
  { type: 'fileStore', label: 'File store', category: 'Data', colour: '#8B5E34' },
  { type: 'cache', label: 'Cache', category: 'Data', colour: '#E08A00' },
  { type: 'queue', label: 'Queue', category: 'Messaging', colour: '#7A5AF8' },
  { type: 'loadBalancer', label: 'Load balancer', category: 'Traffic', colour: '#0E8BD6' },
  { type: 'user', label: 'User', category: 'People', colour: '#2E9E5B' },
  { type: 'client', label: 'Client app', category: 'Clients', colour: '#7A8B2D' },
  { type: 'externalSystem', label: 'External system', category: 'External', colour: '#D2557B' },
  { type: GENERAL_KIND, label: 'General', category: 'Custom blocks', colour: '#64748B' },
]

/**
 * The colours the core blocks are drawn in, in the order the blocks panel first paints them, named as the sheet
 * offers them. A test holds them to the core pack.
 */
export const BLOCK_COLOURS: readonly { value: string; label: string }[] = [
  { value: '#4F6BED', label: 'Blue' },
  { value: '#0E9F8A', label: 'Teal' },
  { value: '#8B5E34', label: 'Brown' },
  { value: '#E08A00', label: 'Orange' },
  { value: '#7A5AF8', label: 'Violet' },
  { value: '#0E8BD6', label: 'Sky blue' },
  { value: '#2E9E5B', label: 'Green' },
  { value: '#3E8ED0', label: 'Light blue' },
  { value: '#7A8B2D', label: 'Olive' },
  { value: '#D2557B', label: 'Rose' },
  { value: '#A21CAF', label: 'Purple' },
  { value: '#64748B', label: 'Slate' },
  { value: '#D4A72C', label: 'Gold' },
]

/** What each icon shows, by the key the canvas knows it by. */
const ICON_NAMES: Readonly<Record<string, string>> = {
  service: 'Box',
  database: 'Database',
  cache: 'Lightning',
  queue: 'Stacked rows',
  loadBalancer: 'Network',
  apiGateway: 'Cable',
  cdn: 'Globe',
  eventLog: 'Book',
  externalSystem: 'Globe',
  user: 'Person',
  softwareSystem: 'Boxes',
  server: 'Server',
  client: 'App window',
  job: 'Timer',
  fileStore: 'Open folder',
  group: 'People',
  note: 'Sticky note',
  patientRecordStore: 'Heart',
  analyticsModel: 'Brain circuit',
  sourceSystem: 'Server',
  saasApplication: 'Cloud',
  onPremisesSystem: 'Building',
  eventProducer: 'Radio',
  fileDrop: 'File upload',
  pubsub: 'Megaphone',
  datastream: 'Activity',
  storageTransferService: 'Archive',
  dataflow: 'Workflow',
  cloudStorage: 'Hard drive',
  bigquery: 'Bar chart',
  bigtable: 'Table',
  dataproc: 'Chip',
  bigquerySqlTransform: 'File with code',
  cloudComposer: 'Waypoints',
  cloudScheduler: 'Calendar',
  knowledgeCatalog: 'Book',
  iam: 'Settings',
  keyManagement: 'Key',
  monitoringLogging: 'Gauge',
  looker: 'Presentation',
  notebook: 'Notebook',
  vertexAi: 'Brain',
  apiApplication: 'Screen and phone',
  component: 'Puzzle piece',
  interface: 'Plug',
  adapter: 'Cable',
  domainModel: 'Shapes',
  inMemoryState: 'Memory stick',
}

/**
 * One tile for each picture the canvas can draw, standing under the first key that picture is known by. Four keys
 * share their picture with another, such as the globe of a CDN and of an external system: one tile answers to both.
 */
export const ICON_CHOICES: readonly { key: string; label: string; picture: LucideIcon }[] = Object.entries(icons).flatMap(([key], at, all) => {
  const picture = icons[key]
  return picture !== undefined && all.findIndex(([, other]) => other === picture) === at ? [{ key, label: ICON_NAMES[key] ?? key, picture }] : []
})

/** How the list speaks of what a type is a kind of: the pack's own label, starting low, as "a kind of file store" reads. */
export function kindLabelOf(packs: readonly PackManifest[], type: string): string {
  const label = typeLabel(packs, type)
  return `a kind of ${label.charAt(0).toLowerCase() + label.slice(1)}`
}

/** The tile that stands for an icon key: the first key of its picture, or the key itself where no tile draws it. */
export function iconTileOf(key: string): string {
  return ICON_CHOICES.find((one) => one.picture === icons[key])?.key ?? key
}
