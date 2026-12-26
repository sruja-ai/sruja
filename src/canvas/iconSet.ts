import {
  Activity,
  AppWindow,
  Archive,
  BookMarked,
  Box,
  Brain,
  BrainCircuit,
  Building2,
  Boxes,
  Cable,
  CalendarClock,
  ChartColumn,
  CircleQuestionMark,
  Cloud,
  Cpu,
  Database,
  FileCode,
  FolderOpen,
  FileUp,
  Gauge,
  Globe,
  Group,
  HardDrive,
  HeartPulse,
  MemoryStick,
  KeyRound,
  Megaphone,
  Plug,
  MonitorSmartphone,
  Network,
  NotebookPen,
  Presentation,
  Puzzle,
  Radio,
  Rows3,
  Search,
  Server,
  Shapes,
  SquareStack,
  StickyNote,
  Timer,
  Table,
  UserCog,
  UserRound,
  Waypoints,
  Workflow,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

/** The icons the canvas knows how to draw. A pack names one by key in its palette. */
export const icons: Record<string, LucideIcon> = {
  service: Box,
  database: Database,
  searchIndex: Search,
  cache: Zap,
  queue: Rows3,
  // A load balancer spreads what arrives over several copies of a service: one way in, and a node for each.
  loadBalancer: Network,
  apiGateway: Cable,
  cdn: Globe,
  eventLog: BookMarked,
  externalSystem: Globe,
  user: UserRound,
  // The whole system being drawn, at the context level: several boxes, standing for its parts.
  softwareSystem: Boxes,
  // A container run for you, with no server of your own to name.
  server: Server,
  client: AppWindow,
  // Work that starts from a clock and ends when it is done.
  job: Timer,
  fileStore: FolderOpen,
  group: Group,
  note: StickyNote,
  patientRecordStore: HeartPulse,
  analyticsModel: BrainCircuit,
  // The GCP data lake pack: neutral icons, one for each block, since no official service icon is used.
  sourceSystem: Server,
  saasApplication: Cloud,
  onPremisesSystem: Building2,
  eventProducer: Radio,
  fileDrop: FileUp,
  pubsub: Megaphone,
  datastream: Activity,
  storageTransferService: Archive,
  dataflow: Workflow,
  cloudStorage: HardDrive,
  bigquery: ChartColumn,
  bigtable: Table,
  dataproc: Cpu,
  bigquerySqlTransform: FileCode,
  // An orchestrator runs scheduled workflows, each a path through steps.
  cloudComposer: Waypoints,
  cloudScheduler: CalendarClock,
  knowledgeCatalog: BookMarked,
  iam: UserCog,
  keyManagement: KeyRound,
  monitoringLogging: Gauge,
  looker: Presentation,
  notebook: NotebookPen,
  vertexAi: Brain,
  apiApplication: MonitorSmartphone,
  // The Component design pack: the parts of one program. A puzzle piece is a part that fits with the others, a plug is
  // what it offers, a cable joins the program to what is outside, and a memory stick is what it holds between calls.
  component: Puzzle,
  interface: Plug,
  adapter: Cable,
  domainModel: Shapes,
  inMemoryState: MemoryStick,
}

/** Shown for a type no active pack defines. */
export const UNKNOWN_ICON: LucideIcon = CircleQuestionMark

/**
 * The mark that says a block or a group opens another diagram: its icon, and how big and how
 * heavy it is drawn, the same on the canvas and in an exported picture.
 */
export const OPENS_MARK = { icon: SquareStack, size: 11, strokeWidth: 2 } as const

/**
 * The drawing of an icon as SVG markup, for a place that cannot show a React element, such as an
 * exported picture. The strokes are `currentColor`, so the picture gives them their colour.
 * Nothing for a key that no icon answers to.
 */
export function iconMarkup(key: string | undefined, size: number): string | null {
  return key ? markupOf(icons[key], size) : null
}

/**
 * The same for any icon, at the weight its strokes are drawn: for a mark of the app's own, such as
 * the one that says a block opens another diagram. Nothing for an icon that cannot be read.
 */
export function markupOf(icon: LucideIcon | undefined, size: number, strokeWidth = 1.75): string | null {
  const shapes = iconShapes(icon)
  if (!shapes) return null

  const body = shapes
    .map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).filter(([name]) => name !== 'key').map(([name, value]) => `${name}="${String(value).replaceAll('"', '&quot;')}"`).join(' ')}/>`)
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
}

/** The shapes an icon is made of, such as a path and its data. */
type Shape = readonly [tag: string, attributes: Record<string, unknown>]

/**
 * Reads an icon's shapes without drawing it. A lucide icon is a wrapper that hands its shapes to
 * one shared icon component, so calling the wrapper's render function hands back the element it
 * would have drawn, with the shapes on it.
 */
function iconShapes(icon: LucideIcon | undefined): readonly Shape[] | null {
  const render = (icon as unknown as { render?: (props: object, ref: null) => unknown }).render
  if (typeof render !== 'function') return null

  const handed = render({ size: 24 }, null) as { props?: { icon?: { node?: unknown } } } | null
  const node = handed?.props?.icon?.node
  return Array.isArray(node) ? (node as readonly Shape[]) : null
}
