import { describe, expect, it } from 'vitest'
import { filterMatches, indentOf, initialsOf, systemTreeOf, treeKey, typeahead, visibleRows } from './mapTree.ts'
import type { VisibleRow } from './mapTree.ts'
import { model, node, stored } from '../testing/fixtures.ts'
import type { StoredDiagram } from './storage.ts'
import type { ModelNode } from '../model/types.ts'

/** A block with the label it shows, since a node fixture is called by its id. */
const block = (id: string, label: string): ModelNode => ({ ...node(id, 'service'), name: label })

/** A diagram that is the inside of a block of another, the way a zoom leaves it. */
const hanging = (of: string, blockId: string): Partial<StoredDiagram> => ({ systemId: 's', parent: { diagramId: of, blockId } })

/** A facts stub that reads each diagram's own count of open questions from a map. */
const ownOf = (own: Record<string, number>) => (diagram: StoredDiagram) => ({
  name: diagram.name,
  level: diagram.model.level,
  questions: own[diagram.id] ?? 0,
})

/** The tree this change draws: a platform with a ledger and a payment API, each drawn in full one level down, and a gateway drawn inside the payment one. The ledger block sits above the payment block, so the ledger's inside comes first. */
const family = (): StoredDiagram[] => {
  const top = model([block('db', 'Ledger db'), block('api', 'Payment API')])
  top.layout = { db: { x: 0, y: 0, w: 200, h: 64 }, api: { x: 0, y: 200, w: 200, h: 64 } }
  return [
    stored('top', 'Orders platform', top.nodes, { systemId: 's', model: top }),
    { ...stored('db-in', 'Ledger inside', [node('table', 'database')]), ...hanging('top', 'db') },
    { ...stored('api-in', 'Payment inside', [node('gate', 'service')]), ...hanging('top', 'api') },
    { ...stored('gate-in', 'Gateway inside', [node('rule', 'service')]), ...hanging('api-in', 'gate') },
  ]
}

/** The tree grown from the diagrams, or a stopped test when there is none. */
const grown = (diagrams: StoredDiagram[], rootId: string, own: Record<string, number> = {}) => {
  const tree = systemTreeOf(diagrams, rootId, ownOf(own))
  if (tree === null) throw new Error(`No tree grew from "${rootId}".`)
  return tree
}

describe('the tree of one system', () => {
  it('hangs the children under the root in the order of the blocks they expand, top to bottom', () => {
    const tree = grown(family(), 'top', { top: 2, 'db-in': 3, 'api-in': 4, 'gate-in': 1 })

    expect(tree.id).toBe('top')
    expect(tree.from).toBe(null)
    expect(tree.own).toBe(2)
    expect(tree.children.map((row) => row.id)).toEqual(['db-in', 'api-in'])
    expect(tree.children.map((row) => row.from)).toEqual(['Ledger db', 'Payment API'])
    expect(tree.children[1]!.own).toBe(4)
    expect(tree.children[1]!.total).toBe(5)
    expect(tree.total).toBe(10)
  })

  it('says nothing when the diagram asked for is not kept', () => {
    expect(systemTreeOf(family(), 'nope', ownOf({}))).toBe(null)
  })

  it('marks a diagram named as a view, and leaves its questions out of the block’s rollup', () => {
    const top = model([{ ...block('api', 'Payment API'), opens: 'api-in', views: [{ label: 'Deployment', diagram: 'api-view' }] }])
    const diagrams = [
      stored('top', 'Orders platform', top.nodes, { systemId: 's', model: top }),
      { ...stored('api-in', 'Payment inside', [node('gate', 'service')]), ...hanging('top', 'api') },
      { ...stored('api-view', 'Payments deployed', [node('pod', 'service')]), ...hanging('top', 'api') },
    ]

    const tree = grown(diagrams, 'top', { 'api-in': 4, 'api-view': 6 })

    expect(tree.children.map((row) => [row.id, row.view])).toEqual([['api-in', undefined], ['api-view', 'Deployment']])
    // The view is shown and counted where it lives, not rolled up through the block it hangs beside.
    expect(tree.total).toBe(4)
    expect(tree.children[1]!.total).toBe(6)
  })

  it('keeps the inside’s questions in the rollup when the block names it a view too', () => {
    const top = model([{ ...block('api', 'Payment API'), opens: 'api-in', views: [{ label: 'Deployment', diagram: 'api-in' }] }])
    const diagrams = [
      stored('top', 'Orders platform', top.nodes, { systemId: 's', model: top }),
      { ...stored('api-in', 'Payment inside', [node('gate', 'service')]), ...hanging('top', 'api') },
    ]

    const tree = grown(diagrams, 'top', { 'api-in': 4 })

    expect(tree.children.map((row) => [row.id, row.view])).toEqual([['api-in', undefined]])
    expect(tree.total).toBe(4)
  })

  it('marks a view another block names, and leaves it out of the rollup', () => {
    const top = model([{ ...block('api', 'Payment API'), views: [{ label: 'Deployment', diagram: 'api-view' }] }, block('web', 'Web')])
    const diagrams = [
      stored('top', 'Orders platform', top.nodes, { systemId: 's', model: top }),
      { ...stored('api-view', 'Payments deployed', [node('pod', 'service')]), ...hanging('top', 'web') },
    ]

    const tree = grown(diagrams, 'top', { 'api-view': 6 })

    expect(tree.children.map((row) => [row.id, row.view])).toEqual([['api-view', 'Deployment']])
    expect(tree.total).toBe(0)
  })

  it('picks rows by their name, by the block they expand, and by a block they hold, whatever the case', () => {
    const diagrams = [
      stored('top', 'Orders platform', [block('front', 'Front'), block('back', 'Back')], { systemId: 's' }),
      { ...stored('named', 'Ledger, inside', [node('x', 'service')]), ...hanging('top', 'front') },
      { ...stored('holder', 'Storage shelf', [block('led', 'Ledger'), block('ldb', 'ledger db')]), ...hanging('top', 'back') },
      { ...stored('child', 'Quiet corner', [node('y', 'service')]), ...hanging('holder', 'led') },
    ]
    const tree = grown(diagrams, 'top')

    // "named" is picked by its name, "child" by the block labelled Ledger it expands, "holder" by the
    // blocks labelled Ledger and ledger db drawn inside it. The root says nothing of a ledger.
    expect(filterMatches(tree, 'ledger')).toEqual(new Set(['named', 'child', 'holder']))
    // Whatever the case: capitals in the text find the lower-case label too.
    expect(filterMatches(tree, 'LEDGER').has('holder')).toBe(true)
    // Text that says nothing, or only spaces, picks nothing.
    expect(filterMatches(tree, '').size).toBe(0)
    expect(filterMatches(tree, '  ').size).toBe(0)
  })

  it('shows the unfolded rows, and with a filter keeps the way up to each match', () => {
    const tree = grown(family(), 'top')
    const folded = new Set(['api-in'])

    expect(visibleRows(tree, folded).map((one) => one.row.id)).toEqual(['top', 'db-in', 'api-in'])
    expect(visibleRows(tree, folded).map((one) => one.depth)).toEqual([0, 1, 1])
    expect(visibleRows(tree, folded).map((one) => one.parent)).toEqual([null, 'top', 'top'])

    // The gateway matches, so the way up to it shows even though its parent is folded, and the
    // ledger's inside is left out.
    const found = visibleRows(tree, folded, { matches: new Set(['gate-in']) })
    expect(found.map((one) => one.row.id)).toEqual(['top', 'api-in', 'gate-in'])
    expect(found.map((one) => one.matched)).toEqual([false, false, true])

    // The row on show stays, though the filter did not pick it.
    const withCurrent = visibleRows(tree, folded, { matches: new Set(['gate-in']), current: 'db-in' })
    expect(withCurrent.map((one) => one.row.id)).toEqual(['top', 'db-in', 'api-in', 'gate-in'])
    expect(withCurrent.find((one) => one.row.id === 'db-in')!.matched).toBe(false)
  })

  it('stands a row held folded open as shown while the filter keeps one of its children on the page, and leaves the held fold alone', () => {
    const tree = grown(family(), 'top')
    const folded = new Set(['api-in'])

    // Without the filter, the held fold closes the row as shown.
    expect(visibleRows(tree, folded).find((one) => one.row.id === 'api-in')!.folded).toBe(true)

    // The gateway matches beneath the folded row: the row shows its children, so it stands open as
    // shown — the keys read it as the open parent it shows as, and ArrowRight steps into it instead
    // of writing an unfold into the held folds.
    const found = visibleRows(tree, folded, { matches: new Set(['gate-in']) })
    const lying = found.find((one) => one.row.id === 'api-in')!
    expect(lying.folded).toBe(false)
    const asShown = new Set(found.filter((one) => one.folded).map((one) => one.row.id))
    expect(treeKey(found, 'api-in', 'ArrowRight', asShown)).toEqual({ cursor: 'gate-in' })

    // ArrowRight from the root steps to the first child still showing: the tree-order first child
    // is left out by the filter, and the step cannot land on a row the page does not hold.
    expect(treeKey(found, 'top', 'ArrowRight', asShown)).toEqual({ cursor: 'api-in' })

    // The held folds themselves are untouched: the row is still folded in them.
    expect(folded.has('api-in')).toBe(true)
  })

  it('does nothing on ArrowRight for an open row with no children showing, instead of crashing', () => {
    // A row the filter picked stands open even when everything beneath it says none of the words
    // (the map's own "payment" on the hl save: the payment's inside picked, its gateway not, the
    // row an open parent on the page all the same). The step has nowhere to land, so the key is a
    // no-op, the way a leaf's is — not a crash, and the cursor stays where it was.
    const tree = grown(family(), 'top')
    const found = visibleRows(tree, new Set<string>(), { matches: new Set(['top', 'api-in']) })
    expect(found.map((one) => one.row.id)).toEqual(['top', 'api-in'])
    expect(treeKey(found, 'api-in', 'ArrowRight', new Set())).toBe(null)
  })
})

describe('walking the rows', () => {
  it('moves the cursor with the arrows, folds and opens with the sides, and jumps with Home and End', () => {
    const tree = grown(family(), 'top')
    const open = new Set<string>()
    const rows = visibleRows(tree, open)

    expect(treeKey(rows, 'top', 'ArrowDown', open)).toEqual({ cursor: 'db-in' })
    expect(treeKey(rows, 'db-in', 'ArrowUp', open)).toEqual({ cursor: 'top' })
    // The arrows hold at the first and last rows.
    expect(treeKey(rows, 'gate-in', 'ArrowDown', open)).toEqual({ cursor: 'gate-in' })
    expect(treeKey(rows, 'top', 'ArrowUp', open)).toEqual({ cursor: 'top' })

    // Into an open parent steps down to its first child; a leaf has nothing beneath.
    expect(treeKey(rows, 'top', 'ArrowRight', open)).toEqual({ cursor: 'db-in' })
    expect(treeKey(rows, 'gate-in', 'ArrowRight', open)).toBe(null)
    // Into a folded parent opens it.
    const shut = new Set(['api-in'])
    const shutRows = visibleRows(tree, shut)
    expect(treeKey(shutRows, 'api-in', 'ArrowRight', shut)).toEqual({ toggle: 'api-in' })

    // Out of an open parent folds it; out of a child steps up to the parent.
    expect(treeKey(rows, 'top', 'ArrowLeft', open)).toEqual({ toggle: 'top' })
    expect(treeKey(rows, 'gate-in', 'ArrowLeft', open)).toEqual({ cursor: 'api-in' })

    expect(treeKey(rows, 'db-in', 'Enter', open)).toEqual({ open: 'db-in' })
    // Space opens the row, as Enter does: it was the tree's way before the walking keys came, and
    // it never belongs to the letters typed instead.
    expect(treeKey(rows, 'db-in', ' ', open)).toEqual({ open: 'db-in' })
    expect(treeKey(rows, 'db-in', 'Home', open)).toEqual({ cursor: 'top' })
    expect(treeKey(rows, 'db-in', 'End', open)).toEqual({ cursor: 'gate-in' })
  })

  it('finds the next row whose name begins with the letters typed, wrapping to the top', () => {
    const row = (id: string, name: string): VisibleRow => ({
      row: { id, name, level: undefined, from: null, own: 0, total: 0, inside: [], children: [] },
      depth: 0,
      parent: null,
      matched: false,
      folded: false,
    })
    const rows = [row('orders', 'Orders'), row('payments', 'Payments'), row('payouts', 'Payouts')]

    expect(typeahead(rows, 'orders', 'pa')).toBe('payments')
    expect(typeahead(rows, 'payments', 'p')).toBe('payouts')
    // The search wraps: from the last row it reads from the top.
    expect(typeahead(rows, 'payouts', 'o')).toBe('orders')
    expect(typeahead(rows, 'orders', 'zz')).toBe(null)
  })
})

describe('the small readings of a row', () => {
  it('shortens a name to the first letters of its words', () => {
    expect(initialsOf('Payments platform')).toBe('PP')
    expect(initialsOf('Payments')).toBe('PA')
    expect(initialsOf('  orders api ')).toBe('OA')
    // One letter per word, read by code points so a picture stays whole.
    expect(initialsOf('🚀 Launch')).toBe('🚀L')
    expect(initialsOf('')).toBe('?')
  })

  it('steps each level in, and holds at the deepest', () => {
    expect(indentOf(3)).toBe(24)
    expect(indentOf(8)).toBe(64)
    expect(indentOf(12)).toBe(64)
  })
})
