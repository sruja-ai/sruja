import { describe, expect, it } from 'vitest'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { childOfBlock, childrenOf, childrenOfBlock, descendantIds, hangOfBlock, pathOf, treeProblems, uniqueNameInSystem, viewsOfBlock, wayTo } from './systems.ts'
import type { Saved } from './storage.ts'

const system = systemRecord('s1', 'Orders system', 'top')
const other = systemRecord('s2', 'Other system', 'far')

/** The system's top, carrying the two blocks children hang from in these fixtures. */
const top = stored('top', 'Orders system', [node('api', 'service'), node('web', 'service')], { systemId: 's1' })

const childOf = (id: string, name: string, diagramId: string, blockId: string, systemId = 's1'): ReturnType<typeof stored> =>
  stored(id, name, [node('db', 'database')], { systemId, parent: { diagramId, blockId } })

const valid = (): Saved => savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'api')], { systems: { s1: system } })

describe('the tree checker', () => {
  it('passes a system whose diagrams all name a kept system', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes a diagram that names no system yet — a save from between the changes — and names one that names a system that is not there', () => {
    const unplaced = stored('unplaced', 'Not yet placed', [node('x', 'service')], { systemId: '' })
    expect(treeProblems(savedWith([unplaced], { systems: {} }))).toEqual([])
    const lost = stored('lost', 'Lost', [node('x', 'service')], { systemId: 'ghost' })
    expect(treeProblems(savedWith([lost], { systems: {} }))).toEqual([{ rule: 1, ids: ['lost'], detail: expect.any(String) }])
  })

  it('passes when exactly one diagram stands above the others, and it is the one the system names as its root', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when a child names a parent kept in the same system', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when the block a child hangs from is one of the parent diagram\'s blocks', () => {
    expect(treeProblems(valid())).toEqual([])
  })

  it('passes when two children hang from different blocks of one parent', () => {
    const saved = savedWith(
      [top, childOf('leaf1', 'Payment API, inside', 'top', 'api'), childOf('leaf2', 'Web, inside', 'top', 'web')],
      { systems: { s1: system } },
    )
    expect(treeProblems(saved)).toEqual([])
  })

  it('passes when a chain of diagrams climbs back to the root', () => {
    const mid = stored('mid', 'Orders API, inside', [node('midblock', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const deep = stored('deep', 'The middle, inside', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'mid', blockId: 'midblock' } })
    expect(treeProblems(savedWith([top, mid, deep], { systems: { s1: system } }))).toEqual([])
  })

  it('passes when two systems each hold a diagram of the same name', () => {
    const far = stored('far', 'lake', [node('x', 'service')], { systemId: 's2' })
    const lake = stored('lake1', 'Lake', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    expect(treeProblems(savedWith([top, lake, far], { systems: { s1: system, s2: other } }))).toEqual([])
  })

  it('names a diagram that names no kept system', () => {
    const loose = stored('loose', 'Loose', [node('x', 'service')], { systemId: 'ghost' })
    const saved = savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'api'), loose], { systems: { s1: system } })

    expect(treeProblems(saved)).toEqual([{ rule: 1, ids: ['loose'], detail: expect.any(String) }])
  })

  it('names the diagrams when a system has more than one diagram with no parent', () => {
    const extra = stored('extra', 'Extra', [node('x', 'service')], { systemId: 's1' })

    expect(treeProblems(savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'api'), extra], { systems: { s1: system } }))).toEqual([
      { rule: 2, ids: ['top', 'extra'], detail: expect.any(String) },
    ])
  })

  it('names a child whose parent diagram is not kept, or is kept in another system', () => {
    const lost = childOf('leaf', 'Orders API, inside', 'ghost', 'api')
    const far = stored('far', 'Other system', [node('x', 'service')], { systemId: 's2' })
    const crossing = childOf('far2', 'Far, inside', 'far', 'x')

    expect(treeProblems(savedWith([top, lost], { systems: { s1: system } }))).toEqual([{ rule: 3, ids: ['leaf'], detail: expect.any(String) }])
    expect(treeProblems(savedWith([top, far, crossing], { systems: { s1: system, s2: other } }))).toEqual([{ rule: 3, ids: ['far2'], detail: expect.any(String) }])
  })

  it('names a child whose block is not one of its parent\'s blocks', () => {
    const saved = savedWith([top, childOf('leaf', 'Orders API, inside', 'top', 'nope')], { systems: { s1: system } })

    expect(treeProblems(saved)).toEqual([{ rule: 4, ids: ['leaf'], detail: expect.any(String) }])
  })

  it('names the two diagrams that hang from one block of one parent', () => {
    const saved = savedWith(
      [top, childOf('leaf1', 'Payment API, inside', 'top', 'api'), childOf('leaf2', 'Orders API, inside', 'top', 'api')],
      { systems: { s1: system } },
    )

    expect(treeProblems(saved)).toEqual([{ rule: 5, ids: ['leaf1', 'leaf2'], detail: expect.any(String) }])
  })

  it('lets named views hang beside the inside, wherever the views are named', () => {
    // The inside hangs from api and api's opens names it. Two more hang from the same diagram's blocks as views:
    // one named on the block they hang from, one named on another block.
    const parent = stored('top', 'Orders system', [
      { ...node('api', 'service'), opens: 'leaf1', views: [{ label: 'Deployment', diagram: 'leaf2' }] },
      { ...node('web', 'service'), views: [{ label: 'Batch process', diagram: 'leaf3' }] },
    ], { systemId: 's1' })
    const saved = savedWith(
      [parent, childOf('leaf1', 'Payment API, inside', 'top', 'api'), childOf('leaf2', 'Payment API, deployed', 'top', 'api'), childOf('leaf3', 'Payment API, in batches', 'top', 'web')],
      { systems: { s1: system } },
    )

    expect(treeProblems(saved)).toEqual([])
  })

  it('lets every hang of a block be a named view, where none is the inside', () => {
    const parent = stored('top', 'Orders system', [
      { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'leaf1' }, { label: 'Batch process', diagram: 'leaf2' }] },
    ], { systemId: 's1' })
    const saved = savedWith(
      [parent, childOf('leaf1', 'Payment API, deployed', 'top', 'api'), childOf('leaf2', 'Payment API, in batches', 'top', 'api')],
      { systems: { s1: system } },
    )

    expect(treeProblems(saved)).toEqual([])
  })

  it('reads a view from the block that names it, not from the block it hangs from', () => {
    const parent = stored('top', 'Orders system', [
      { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'leaf1' }] },
      node('web', 'service'),
    ], { systemId: 's1' })
    const diagrams = [parent, childOf('leaf1', 'Payment API, deployed', 'top', 'web')]

    expect(viewsOfBlock('top', 'api', diagrams).map((one) => one.id)).toEqual(['leaf1'])
    expect(viewsOfBlock('top', 'web', diagrams)).toEqual([])
    // The hang is still a view beside the block it hangs from, so no map counts it as a level.
    expect(hangOfBlock('top', 'web', 'leaf1', diagrams)).toEqual({ view: 'Deployment' })
  })

  it('keeps the inside’s depth and questions when a block names it again as a view', () => {
    const parent = stored('top', 'Orders system', [
      { ...node('api', 'service'), opens: 'leaf1', views: [{ label: 'Deployment', diagram: 'leaf1' }] },
    ], { systemId: 's1' })
    const diagrams = [parent, childOf('leaf1', 'Payment API, inside', 'top', 'api')]

    expect(viewsOfBlock('top', 'api', diagrams)).toEqual([])
    expect(hangOfBlock('top', 'api', 'leaf1', diagrams)).toBe('inside')
  })

  it('still names a hang that is neither the inside its opens names nor anybody\u2019s view', () => {
    const parent = stored('top', 'Orders system', [{ ...node('api', 'service'), opens: 'leaf1' }], { systemId: 's1' })
    const saved = savedWith(
      [parent, childOf('leaf1', 'Payment API, inside', 'top', 'api'), childOf('leaf2', 'Payment API, deployed', 'top', 'api')],
      { systems: { s1: system } },
    )

    expect(treeProblems(saved)).toEqual([{ rule: 5, ids: ['leaf2'], detail: expect.any(String) }])
  })

  it('names the block that opened a view as the way up, not the block the tree hangs it from', () => {
    const top = stored('top', 'Orders system', [{ ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'leaf' }] }, node('web', 'service')], { systemId: 's1' })
    const view = stored('leaf', 'Payment API, deployed', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'web' } })
    const openedFromApi = [{ diagram: 'top', name: 'Orders system', block: 'api', view: true }]

    // Opened as a view from api: api is the way up, though the view hangs from web.
    expect(wayTo('leaf', [top, view], openedFromApi)).toEqual([{ diagram: 'top', name: 'Orders system', block: 'api', view: true }])
    // Without that record, the tree's own parent is the way, as it always was.
    expect(wayTo('leaf', [top, view], [])).toEqual([{ diagram: 'top', name: 'Orders system', block: 'web' }])
  })

  it('resolves the inside of a block that has named views hanging beside it, whatever order the file gave', () => {    // The view stands first in the kept list, the way a hand-written file might name it, yet opens
    // says which one is the inside.
    const parent = stored('top', 'Orders system', [{ ...node('api', 'service'), opens: 'inside1' }], { systemId: 's1' })
    const view = childOf('view1', 'Payment API, deployed', 'top', 'api')
    const inside = childOf('inside1', 'Payment API, inside', 'top', 'api')

    expect(childOfBlock('top', 'api', [parent, view, inside])?.id).toBe('inside1')
    expect(childrenOfBlock('top', 'api', [parent, view, inside]).map((one) => one.id)).toEqual(['view1', 'inside1'])
  })

  it('resolves the only hang as the inside, as it always did, and the first where opens says nothing', () => {
    const parent = stored('top', 'Orders system', [node('api', 'service')], { systemId: 's1' })
    const only = childOf('leaf', 'Payment API, inside', 'top', 'api')
    const first = childOf('first', 'Payment API, one say', 'top', 'api')
    const second = childOf('second', 'Payment API, another say', 'top', 'api')

    expect(childOfBlock('top', 'api', [parent, only])?.id).toBe('leaf')
    expect(childOfBlock('top', 'api', [parent, first, second])?.id).toBe('first')
  })

  it('resolves no inside where every hang of a block is a named view, and finds the one hang nobody names', () => {
    // A block with nothing to open, and views hanging beside no inside at all (#220, rule 5): it has
    // no inside. Beside a view, the hang nobody names as a view is the inside.
    const parent = stored('top', 'Orders system', [{ ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'view1' }, { label: 'Batch process', diagram: 'view2' }] }], { systemId: 's1' })
    const view1 = childOf('view1', 'Payment API, deployed', 'top', 'api')
    const view2 = childOf('view2', 'Payment API, in batches', 'top', 'api')

    expect(childOfBlock('top', 'api', [parent, view1, view2])).toBeUndefined()

    const withInside = stored('top2', 'Orders system again', [{ ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'view1' }] }], { systemId: 's1' })
    const lone = childOf('lone', 'Payment API, inside', 'top2', 'api')
    expect(childOfBlock('top2', 'api', [withInside, view1, lone])?.id).toBe('lone')
  })

  it('keeps diagrams apart whose ids would run together were they joined with a space', () => {
    // Rule 5 groups the hangs of a block. Joined with a space, the pairs below read as one and the same.
    const payA = systemRecord('s1', 'Payments', 'pay ments')
    const one = stored('pay ments', 'Payments', [node('api', 'service')], { systemId: 's1' })
    const hang1 = childOf('h1', 'One, inside', 'pay ments', 'api')
    const payB = systemRecord('s2', 'Payments again', 'pay')
    const two = stored('pay', 'Payments again', [node('ments api', 'service')], { systemId: 's2' })
    const hang2 = childOf('h2', 'Two, inside', 'pay', 'ments api', 's2')

    expect(treeProblems(savedWith([one, two, hang1, hang2], { systems: { s1: payA, s2: payB } }))).toEqual([])
  })

  it('names the diagrams when following parents goes round in a circle and never reaches the root', () => {
    // The root stands beside the circle, so only the rule about cycles is broken.
    const a = stored('a', 'A', [node('ax', 'service')], { systemId: 's1', parent: { diagramId: 'b', blockId: 'bx' } })
    const b = stored('b', 'B', [node('bx', 'service')], { systemId: 's1', parent: { diagramId: 'a', blockId: 'ax' } })

    expect(treeProblems(savedWith([top, a, b], { systems: { s1: system } }))).toEqual([{ rule: 6, ids: ['a', 'b'], detail: expect.any(String) }])
  })

  it('names the diagrams of one system that share a name, whatever the case', () => {
    const lake1 = stored('lake1', 'Lake', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const lake2 = stored('lake2', 'lake', [node('db2', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'web' } })

    expect(treeProblems(savedWith([top, lake1, lake2], { systems: { s1: system } }))).toEqual([
      { rule: 7, ids: ['lake1', 'lake2'], detail: expect.any(String) },
    ])
  })
})

describe('the shape of a tree, read from the parents', () => {
  /** The parent's blocks are laid out so that reading order is: the high one, the one to its right, then the low one. */
  const parent = (): ReturnType<typeof stored> =>
    stored(
      'top',
      'Orders system',
      [node('b-high', 'service'), node('b-right', 'service'), node('b-low', 'service')],
      {
        systemId: 's1',
        model: {
          ...stored('x', 'x', []).model,
          layout: { 'b-high': { x: 0, y: 0, w: 200, h: 64 }, 'b-right': { x: 300, y: 0, w: 200, h: 64 }, 'b-low': { x: 0, y: 200, w: 200, h: 64 } },
        },
      },
    )
  const tree = (): ReturnType<typeof stored>[] => {
    const root = parent()
    const mid = stored('mid', 'The high one, inside', [node('m', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'b-high' } })
    const right = stored('right', 'The right one, inside', [node('r', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'b-right' } })
    const low = stored('low', 'The low one, inside', [node('l', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'b-low' } })
    const deep = stored('deep', 'The middle, inside', [node('d', 'service')], { systemId: 's1', parent: { diagramId: 'mid', blockId: 'm' } })
    return [root, mid, right, low, deep]
  }

  it('lists the children in the order of the blocks they hang from: top to bottom, then left to right', () => {
    expect(childrenOf('top', tree()).map((diagram) => diagram.id)).toEqual(['mid', 'right', 'low'])
  })

  it('says the way from the root to a diagram', () => {
    expect(pathOf('deep', tree()).map((diagram) => diagram.id)).toEqual(['top', 'mid', 'deep'])
    expect(pathOf('top', tree()).map((diagram) => diagram.id)).toEqual(['top'])
    expect(pathOf('ghost', tree())).toEqual([])
  })

  it('finds the diagram a block is the inside of, and finds none when the block has no inside', () => {
    expect(childOfBlock('top', 'b-low', tree())?.id).toBe('low')
    expect(childOfBlock('top', 'nothing', tree())).toBeUndefined()
    expect(childOfBlock('mid', 'm', tree())?.id).toBe('deep')
  })

  it('lists everything beneath a diagram, each subtree before moving on', () => {
    expect(descendantIds('top', tree())).toEqual(['mid', 'deep', 'right', 'low'])
    expect(descendantIds('mid', tree())).toEqual(['deep'])
    expect(descendantIds('deep', tree())).toEqual([])
  })

  it('gives a name that no diagram of the system has yet, adding " (2)" and so on when it must', () => {
    expect(uniqueNameInSystem('Payment API', [])).toBe('Payment API')
    expect(uniqueNameInSystem('Payment API', ['payment api'])).toBe('Payment API (2)')
    expect(uniqueNameInSystem('Payment API', ['payment api', 'payment api (2)'])).toBe('Payment API (3)')
    expect(uniqueNameInSystem('Payment API', ['other'])).toBe('Payment API')
  })
})
