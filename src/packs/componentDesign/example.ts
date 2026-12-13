import type { Interaction } from '../../model/connections.ts'
import type { ModelEdge, ModelNode, Props } from '../../model/types.ts'
import { core } from '../core/manifest.ts'
import type { Example } from '../types.ts'
import { layers } from './starters.ts'

/*
 * The sample: the inside of a booking service, in the pack's four layers. Each layer says what it needs from below as an interface of
 * its own, and the layer below carries it out. Two things are drawn wrong on purpose, and the review asks about them and nothing else:
 * the booking flow and availability depend on each other round a circle, and the flow depends on the ledger adapter in the layer below
 * it, where it should depend on an interface. What feeds the service, and what it feeds, stand in above and below, as a diagram reached
 * from another has them.
 *
 * It is laid out to be read top to bottom. Each layer is a band across. The way in and the way out are one column, so a line between
 * two of its blocks is straight; the flow and availability are side by side, so their two lines are two straight ones; and the one line
 * that has to cross a band does so where nothing is drawn.
 */

/** How wide and tall a block is. */
const SIZE = { w: 220, h: 64 } as const

/** Where each column of blocks starts. The room between two is where the words on a line go, and where a line turns. */
const COLUMN = { edge: 60, left: 500, middle: 880, right: 1240 } as const

/** Where each row starts: a stand-in above everything, then the four layers, then a stand-in below everything. */
const ROW = { requests: 0, presentation: 200, application: 380, under: 500, domain: 700, infrastructure: 850, out: 1000 } as const

/** A part of the program, in one of the layers. */
const part = (id: string, type: string, name: string, layer: string): ModelNode => ({ id, type, name, props: {}, layer })

/** Something outside the program that stands in for a block drawn in full in the diagram this one was reached from. */
const standIn = (id: string, type: string, name: string): ModelNode => ({ id, type, name, props: {}, standIn: true, opens: 'booking-service' })

/** A line between two blocks, saying what it does. */
const line = (id: string, from: string, to: string, interaction: Interaction, label: string, extra: Props = {}): ModelEdge => ({
  id,
  from,
  to,
  props: { interaction, ...extra },
  label,
})

const nodes: ModelNode[] = [
  standIn('gateway', 'externalSystem', 'Gateway'),
  part('screen', 'component', 'Booking screen', 'presentation'),
  part('booking', 'interface', 'Booking', 'presentation'),
  part('flow', 'component', 'Booking flow', 'application'),
  part('search', 'component', 'Availability', 'application'),
  part('held', 'inMemoryState', 'Rooms held', 'application'),
  part('pricing', 'interface', 'Pricing', 'application'),
  part('prices', 'domainModel', 'Price list', 'domain'),
  part('ledger', 'adapter', 'Ledger adapter', 'infrastructure'),
  standIn('queue', 'queue', 'Ledger queue'),
]

const edges: ModelEdge[] = [
  line('e-in', 'gateway', 'screen', 'call', 'a booking asked for'),
  line('e-screen', 'screen', 'booking', 'depends', 'to make a booking'),
  line('e-booking', 'flow', 'booking', 'implements', 'the booking the screen needs'),
  line('e-circle', 'flow', 'search', 'depends', 'whether a room is free'),
  line('e-circle-back', 'search', 'flow', 'depends', 'the stay being booked'),
  line('e-price', 'flow', 'pricing', 'depends', 'the price of the stay'),
  line('e-prices', 'prices', 'pricing', 'implements', 'the prices the flow asks for'),
  line('e-held', 'search', 'held', 'read-write', 'held while a booking is made'),
  line('e-ledger', 'flow', 'ledger', 'depends', 'writes each booking'),
  line('e-out', 'ledger', 'queue', 'sends', 'each booking, once'),
]

/** Where each block sits: its row and column. */
const place = (id: string, column: keyof typeof COLUMN, row: keyof typeof ROW) => ({ id, at: { x: COLUMN[column], y: ROW[row], ...SIZE } })

const placed = [
  // What stands at the edge, and the column it feeds and is fed by: the way in, the screen, the flow, the way out.
  place('gateway', 'left', 'requests'),
  place('screen', 'left', 'presentation'),
  place('flow', 'left', 'application'),
  place('ledger', 'left', 'infrastructure'),
  place('queue', 'left', 'out'),
  // Beside the flow: what it goes round a circle with, what that holds, and the two interfaces.
  place('search', 'edge', 'application'),
  place('held', 'edge', 'under'),
  place('booking', 'middle', 'presentation'),
  place('pricing', 'right', 'application'),
  place('prices', 'right', 'domain'),
]

export const bookingExample: Example = {
  id: 'component-booking',
  name: 'Booking service, inside',
  description: 'The inside of one service in four layers, with a circle of dependencies and a layer reaching below it, each asked about.',
  // The example is a file like any other: it lists the packs it was drawn with, core first.
  model: {
    version: 1,
    nodes,
    edges,
    layout: Object.fromEntries(placed.map(({ id, at }) => [id, at])),
    dismissed: [],
    packs: [
      { id: core.id, version: core.version },
      { id: 'component-design', version: '0.1.0' },
    ],
    layers: [...layers],
  },
}
