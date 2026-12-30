import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PaletteEntry, PackManifest } from '../packs/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model, ModelNode } from './types.ts'
import { emptyModel, nextId } from './defaults.ts'
import { addGroup } from './groups.ts'
import {
  addBlock,
  addComment,
  addConnection,
  moveBlocks,
  removeElements,
  removeComment,
  removeGroup,
  resizeBlock,
  defineBlockType,
  redefineBlockType,
  removeBlockType,
  setDismissalNote,
  setDismissed,
  setPackActive,
  ungroup,
  updateBlock,
  updateBlocks,
  updateComment,
  updateConnection,
  updateConnections,
  updateEdge,
} from './ops.ts'
import { confirmEvidence } from './evidence.ts'

const packs = [core]

describe('addBlock', () => {
  it('adds a block with the default properties, a readable id and name, and a place on the canvas', () => {
    const next = addBlock(emptyModel(), 'database', { x: 100, y: 50 }, packs)

    expect(next.nodes).toEqual([{ id: 'db1', type: 'database', name: 'Database 1', props: { replicas: 1, backups: false, stateful: true } }])
    expect(next.layout).toEqual({ db1: { x: 100, y: 50, w: 200, h: 64 } })
  })

  it('numbers the next block of a type after the ones already there', () => {
    const first = addBlock(emptyModel(), 'service', { x: 0, y: 0 }, packs)
    const second = addBlock(first, 'service', { x: 300, y: 0 }, packs)

    expect(second.nodes.map((n) => [n.id, n.name])).toEqual([
      ['svc1', 'Service 1'],
      ['svc2', 'Service 2'],
    ])
  })

  it('reuses the number of a block that was removed', () => {
    const two = addBlock(addBlock(emptyModel(), 'service', { x: 0, y: 0 }, packs), 'service', { x: 300, y: 0 }, packs)
    const withoutFirst = removeElements(two, ['svc1'], [])

    expect(addBlock(withoutFirst, 'service', { x: 600, y: 0 }, packs).nodes.map((n) => n.id)).toEqual(['svc2', 'svc1'])
  })

  it('nudges a block off the one it was dropped exactly on top of', () => {
    const first = addBlock(emptyModel(), 'service', { x: 100, y: 50 }, packs)

    expect(addBlock(first, 'service', { x: 100, y: 50 }, packs).layout.svc2).toEqual({ x: 128, y: 78, w: 300, h: 64 })
  })

  it('gives a block from no known pack empty properties and an id from its type', () => {
    const next = addBlock(emptyModel(), 'mainframe', { x: 0, y: 0 }, packs)

    expect(next.nodes).toEqual([{ id: 'mainframe1', type: 'mainframe', name: 'Mainframe 1', props: {} }])
  })

  it('leaves the model it was given untouched', () => {
    const before = emptyModel()

    addBlock(before, 'service', { x: 0, y: 0 }, packs)

    expect(before).toEqual(emptyModel())
  })
})

describe('addConnection', () => {
  it('adds a connection with the default properties and the next free id', () => {
    const withBlocks = addBlock(addBlock(emptyModel(), 'service', { x: 0, y: 0 }, packs), 'database', { x: 300, y: 0 }, packs)

    const next = addConnection(withBlocks, 'svc1', 'db1', packs)

    expect(next.edges).toEqual([{ id: 'e1', from: 'svc1', to: 'db1', props: { call: 'sync', timeoutMs: null, circuitBreaker: false } }])
    expect(addConnection(next, 'db1', 'svc1', packs).edges.map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('says what the new connection does, where the packs say what usually comes after the block at its tail', () => {
    const drawn = model([node('svc', 'service'), node('q', 'queue'), node('cache', 'cache'), node('worker', 'service'), node('person', 'user'), node('phone', 'client')])
    const lineFrom = (from: string, to: string) => addConnection(drawn, from, to, packs).edges.at(-1)?.props
    const plain = { call: 'sync', timeoutMs: null, circuitBreaker: false }

    // A line from a service to a queue sends, one from a queue to a service is taken, and one to a cache reads.
    expect(lineFrom('svc', 'q')).toEqual({ ...plain, call: 'async', interaction: 'sends' })
    expect(lineFrom('q', 'worker')).toEqual({ ...plain, call: 'async', interaction: 'takes' })
    expect(lineFrom('svc', 'cache')).toEqual({ ...plain, interaction: 'reads' })
    // A person uses an app: they do not call it.
    expect(lineFrom('person', 'phone')).toEqual({ ...plain, interaction: 'uses' })
    // Where nothing is said, the connection is a plain call as before.
    expect(lineFrom('svc', 'worker')).toEqual(plain)
  })

  it('adds nothing when the two blocks are already joined just so, and a second one once the first is changed', () => {
    const withBlocks = addBlock(addBlock(emptyModel(), 'service', { x: 0, y: 0 }, packs), 'database', { x: 300, y: 0 }, packs)
    const joined = addConnection(withBlocks, 'svc1', 'db1', packs)

    // Joined the same way round, with nothing set: the diagram is handed back as it was.
    expect(addConnection(joined, 'svc1', 'db1', packs)).toBe(joined)

    // Earlier drawings stored the old zero default. Joining again must not duplicate it.
    const legacy = updateConnection(joined, 'e1', { retries: 0 })
    expect(addConnection(legacy, 'svc1', 'db1', packs)).toBe(legacy)
    expect(legacy.edges[0]!.props.retries).toBe(0)

    // The other way round is another connection.
    expect(addConnection(joined, 'db1', 'svc1', packs).edges).toHaveLength(2)

    // Once the first one carries something else, joining again adds one with the defaults.
    const asyncCall = updateConnection(joined, 'e1', { call: 'async' })
    expect(addConnection(asyncCall, 'svc1', 'db1', packs).edges.map((e) => [e.id, e.props.call])).toEqual([
      ['e1', 'async'],
      ['e2', 'sync'],
    ])
    // A label or another line makes a connection its own as well.
    expect(addConnection(updateEdge(joined, 'e1', { label: 'orders' }), 'svc1', 'db1', packs).edges).toHaveLength(2)
  })
})

describe('updateBlock', () => {
  it('changes a property and leaves the rest alone', () => {
    const next = updateBlock(model([node('svc', 'service', { instances: 1, stateless: true })]), 'svc', { props: { instances: 3 } })

    expect(next.nodes[0]?.props).toEqual({ instances: 3, stateless: true })
  })

  it('can set a property to nothing', () => {
    const next = updateBlock(model([node('cache', 'cache', { ttlSeconds: 60 })]), 'cache', { props: { ttlSeconds: null } })

    expect(next.nodes[0]?.props.ttlSeconds).toBeNull()
  })

  it('can remove a property at the same time as it changes another', () => {
    const next = updateBlock(model([node('db1', 'database', { replicas: 1, region: 'eu-west' })]), 'db1', { props: { replicas: 3 }, removeProps: ['region'] })

    expect(next.nodes[0]?.props).toEqual({ replicas: 3 })
  })

  it('renames and annotates', () => {
    const next = updateBlock(model([node('svc', 'service')]), 'svc', { name: 'Orders API', notes: 'Owned by checkout.' })

    expect(next.nodes[0]).toMatchObject({ name: 'Orders API', notes: 'Owned by checkout.' })
  })

  it('locks and unlocks, and leaves unlocked out of the file', () => {
    const locked = updateBlock(model([node('svc', 'service')]), 'svc', { locked: true })
    expect(locked.nodes[0]?.locked).toBe(true)

    const unlocked = updateBlock(locked, 'svc', { locked: false })
    expect(unlocked.nodes[0]).toEqual(node('svc', 'service'))
  })

  it('makes a block a stand-in for one in another diagram, and a block of this diagram again', () => {
    const standIn = updateBlock(model([node('svc', 'service')]), 'svc', { standIn: true })
    expect(standIn.nodes[0]?.standIn).toBe(true)

    expect(updateBlock(standIn, 'svc', { standIn: false }).nodes[0]).toEqual(node('svc', 'service'))
  })

  it('has a block open another diagram, and stops it doing so, leaving nothing in the file', () => {
    const linked = updateBlock(model([node('svc', 'service')]), 'svc', { opens: 'dk2j4' })
    expect(linked.nodes[0]?.opens).toBe('dk2j4')

    expect(updateBlock(linked, 'svc', { opens: null }).nodes[0]).toEqual(node('svc', 'service'))
  })
})

describe('taking a property away', () => {
  const stored = model([node('db1', 'database', { replicas: 2, region: 'eu-west' })], [edge('db1', 'db1', { call: 'async', purpose: 'reports' })])

  it('removes it from a block, as if it had never been stored', () => {
    expect(updateBlock(stored, 'db1', { removeProps: ['region'] }).nodes[0]?.props).toEqual({ replicas: 2 })
  })

  it('removes it from a connection', () => {
    expect(updateConnection(stored, 'db1->db1', {}, ['purpose']).edges[0]?.props).toEqual({ call: 'async' })
  })
})

describe('updateConnection', () => {
  it('changes the properties of one connection', () => {
    const next = updateConnection(model([], [edge('svc', 'db', { call: 'sync', retries: 0 })]), 'svc->db', { retries: 2 })

    expect(next.edges[0]?.props).toEqual({ call: 'sync', retries: 2 })
  })
})

describe('updateBlocks', () => {
  it('changes the blocks named, and only those', () => {
    const next = updateBlocks(model([node('svc1', 'service'), node('svc2', 'service'), node('db1', 'database')]), ['svc1', 'svc2'], { props: { instances: 4 } })

    expect(next.nodes.map((n) => n.props.instances)).toEqual([4, 4, undefined])
  })

  it('takes a property away from every block named', () => {
    const next = updateBlocks(model([node('svc1', 'service', { instances: 4 }), node('svc2', 'service', { instances: 4 })]), ['svc1', 'svc2'], { removeProps: ['instances'] })

    expect(next.nodes.map((n) => n.props)).toEqual([{}, {}])
  })

  it('leaves the model it was given untouched', () => {
    const before = model([node('svc1', 'service')])
    updateBlocks(before, ['svc1'], { props: { instances: 4 } })
    expect(before).toEqual(model([node('svc1', 'service')]))
  })
})

describe('updateConnections', () => {
  it('changes the connections named, and only those', () => {
    const before = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c')])

    const next = updateConnections(before, ['a->b'], { timeoutMs: 2000 })

    expect(next.edges.map((e) => e.props.timeoutMs)).toEqual([2000, undefined])
  })
})

describe('block types a drawing defines', () => {
  const entry = { type: 'paymentService', label: 'Payment service', colour: '#4F6BED', category: 'Payments', extends: 'service', defaults: { instances: 1 } }

  it('defines a block type with an id of its own shape, and two of one name do not share it', () => {
    const first = defineBlockType(model([]), entry)
    expect(first.model.blocks?.map((b) => b.type)).toEqual(['paymentService'])

    const second = defineBlockType(first.model, { ...entry, type: 'paymentService' })
    expect(second.model.blocks?.map((b) => b.type)).toEqual(['paymentService'])
    expect(second.warnings).toEqual(['A block type called paymentService is already defined, so the new one is not added.'])
  })

  it('refuses a custom type the file reader would drop', () => {
    const full = { ...model([]), blocks: Array.from({ length: 20 }, (_, i) => ({ ...entry, type: `type${i}` })) }
    const refused = defineBlockType(full, entry)
    expect(refused.model).toBe(full)
    expect(refused.warnings[0]).toMatch(/20 custom block types/)
    expect(defineBlockType(full, full.blocks[0]!).warnings[0]).toContain('already defined')
  })

  it('says how many types there are when a diagram has more than the limit', () => {
    const full = { ...model([]), blocks: Array.from({ length: 23 }, (_, i) => ({ ...entry, type: `type${i}` })) }
    const refused = defineBlockType(full, { ...entry, type: 'one-more' })
    expect(refused.model).toBe(full)
    expect(refused.warnings).toEqual(['This diagram has 23 custom block types. One can be added only when there are fewer than 20, so remove 4 first.'])
  })

  it('takes a block type away, turning its blocks into the kind they extend, or taking them away with it', () => {
    const defined = { ...model([node('pay1', 'paymentService'), node('svc1', 'service')], [edge('pay1', 'svc1')]), blocks: [entry] }

    const plain = removeBlockType(defined, 'paymentService', 'plain')
    expect(plain.blocks).toBeUndefined()
    expect(plain.nodes.find((n) => n.id === 'pay1')?.type).toBe('service')
    expect(plain.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['pay1->svc1'])

    const gone = removeBlockType(defined, 'paymentService', 'blocks')
    expect(gone.blocks).toBeUndefined()
    expect(gone.nodes.map((n) => n.id)).toEqual(['svc1'])
    expect(gone.edges).toEqual([])
  })

  describe('changing one that is defined (#571)', () => {
    const other = { type: 'ledger', label: 'Ledger', colour: '#0E9F8A', category: 'Data', extends: 'database' }
    const drawn = { ...model([node('pay1', 'paymentService', { instances: 2 }), node('svc1', 'service')]), blocks: [entry, other] }
    const changed: PaletteEntry = { ...entry, label: 'Payment ledger', icon: 'database', props: [{ key: 'settlesIn', label: 'Settles in', type: 'text' }] }

    it('replaces the type where it stood, and the blocks drawn with it keep their type and their values', () => {
      const next = redefineBlockType(drawn, changed)

      expect(next.blocks).toEqual([changed, other])
      expect(next.nodes).toBe(drawn.nodes)
      expect(next.edges).toBe(drawn.edges)
      expect(next.layout).toBe(drawn.layout)
      expect(drawn.blocks).toEqual([entry, other])
    })

    it('hands back the same model when nothing changed, or when no type of that id is defined', () => {
      const empty = model([])
      expect(redefineBlockType(drawn, entry)).toBe(drawn)
      expect(redefineBlockType(drawn, { ...entry, label: 'Payment ledger', type: 'notDefined' })).toBe(drawn)
      expect(redefineBlockType(empty, changed)).toBe(empty)
    })

    it('is not an addition: a diagram at the limit of types can still change one', () => {
      const full = { ...model([]), blocks: Array.from({ length: 20 }, (_, i) => ({ ...entry, type: `type${i}` })) }
      const next = redefineBlockType(full, { ...full.blocks[7]!, label: 'Renamed' })

      expect(next.blocks).toHaveLength(20)
      expect(next.blocks?.map((one) => one.label)).toEqual([...Array.from({ length: 20 }, (_, i) => (i === 7 ? 'Renamed' : 'Payment service'))])
      expect(defineBlockType(full, { ...entry, type: 'one-more' }).warnings).toHaveLength(1)
    })

    it('writes a file that opens again as it was, values included', async () => {
      const { parseModel } = await import('./validate.ts')
      const saved = JSON.parse(JSON.stringify(redefineBlockType(drawn, changed)))
      const opened = await parseModel(saved, [core])

      expect(opened.ok && opened.model.blocks).toEqual([changed, other])
      expect(opened.ok && opened.model.nodes[0]?.props).toEqual({ instances: 2 })
    })
  })
})

describe('comments', () => {
  it('adds a comment beside a block, with who wrote it and when, and an id of its own', () => {
    const m = model([node('db1', 'database')])

    const added = addComment(m, 'db1', 'Asha', 'Do we need a read replica before launch?', '2026-12-13T10:15:00Z')
    expect(added.comments).toEqual([{ id: 'c1', target: 'db1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Do we need a read replica before launch?' }])

    // Without a time given, it takes the moment it is made.
    expect(typeof addComment(m, 'db1', 'Asha', 'Words.').comments?.[0]?.at).toBe('string')
  })

  it('changes only the words of the comment named, and keeps who wrote it and when', () => {
    const m = addComment(model([node('db1', 'database')]), 'db1', 'Asha', 'First words.', '2026-12-13T10:15:00Z')

    const changed = updateComment(m, 'c1', 'Do we need a read replica before launch?')

    expect(changed.comments).toEqual([{ id: 'c1', target: 'db1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Do we need a read replica before launch?' }])
    expect(updateComment(m, 'no-such-comment', 'Words.')).toBe(m)
  })

  it('takes a comment away, and takes no notice of one that is not there', () => {
    const m = addComment(model([node('db1', 'database')]), 'db1', 'Asha', 'Words.', '2026-12-13T10:15:00Z')

    expect(removeComment(m, 'c1').comments).toBeUndefined()
    expect(removeComment(m, 'no-such-comment')).toBe(m)
  })
})

describe('nextId', () => {
  it('gives an id that nothing in the diagram refers to, not even a dismissed question', () => {
    const before = model([node('svc1', 'service')], [], ['core-no-timeout:svc3'])

    expect(nextId(before, 'svc')).toBe('svc2')
    expect(nextId(model([], [], ['core-no-timeout:svc1']), 'svc')).toBe('svc2')
  })

  it('gives a comment an id the comments in the file do not already carry', () => {
    const commented = { ...model([node('svc1', 'service')]), comments: [{ id: 'c1', target: 'svc1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Words.' }] }

    expect(nextId(commented, 'c')).toBe('c2')
  })
})

describe('moveBlocks', () => {
  it('moves the listed blocks to new positions and nothing else', () => {
    const next = moveBlocks(model([node('a', 'service'), node('b', 'service')]), [{ id: 'a', x: 10, y: 20 }])

    expect(next.layout).toEqual({ a: { x: 10, y: 20, w: 200, h: 64 }, b: { x: 240, y: 0, w: 200, h: 64 } })
    expect(next.nodes).toEqual(model([node('a', 'service'), node('b', 'service')]).nodes)
  })
})

describe('resizeBlock', () => {
  it('changes the size of a block and keeps its position', () => {
    expect(resizeBlock(model([node('db', 'database')]), 'db', { w: 320, h: 120 }).layout.db).toEqual({ x: 0, y: 0, w: 320, h: 120 })
  })
})

describe('removeElements', () => {
  it('removes blocks, their positions and every connection touching them', () => {
    const next = removeElements(model([node('a', 'service'), node('b', 'service'), node('c', 'cache')], [edge('a', 'b'), edge('c', 'a'), edge('b', 'c')]), ['a'], [])

    expect(next.nodes.map((n) => n.id)).toEqual(['b', 'c'])
    expect(next.edges.map((e) => e.id)).toEqual(['b->c'])
    expect(Object.keys(next.layout)).toEqual(['b', 'c'])
  })

  it('removes only the connections it is asked to remove', () => {
    const next = removeElements(model([node('a', 'service'), node('b', 'service'), node('c', 'cache')], [edge('a', 'b'), edge('b', 'c')]), [], ['a->b'])

    expect(next.edges.map((e) => e.id)).toEqual(['b->c'])
    expect(next.nodes).toHaveLength(3)
  })

  it('drops the questions that were dismissed for what it removes', () => {
    const next = removeElements(model([node('a', 'service'), node('b', 'service')], [edge('a', 'b')], ['core-no-timeout:a->b', 'core-db-no-replica:b']), ['a'], [])

    expect(next.dismissed).toEqual(['core-db-no-replica:b'])
  })
})

/* A zone holding a database and a smaller group, itself holding an archive store; a service outside. */
const nested = () => {
  const zone: ModelNode = node('zone', 'group', { kind: 'zone' })
  const vault: ModelNode = { ...node('vault', 'group'), parent: 'zone' }
  const db: ModelNode = { ...node('db', 'database'), parent: 'zone' }
  const archive: ModelNode = { ...node('archive', 'database'), parent: 'vault' }
  const m = model([zone, vault, db, archive, node('svc', 'service')], [edge('svc', 'db'), edge('db', 'archive')], ['core-db-no-replica:archive'])
  return {
    ...m,
    layout: {
      zone: { x: 200, y: 100, w: 400, h: 240 },
      vault: { x: 240, y: 40, w: 120, h: 120 },
      db: { x: 40, y: 60, w: 200, h: 64 },
      archive: { x: 20, y: 30, w: 80, h: 48 },
      svc: { x: 0, y: 0, w: 200, h: 64 },
    },
  }
}
const where = (m: Model) => m.nodes.map((block) => [block.id, block.parent ?? 'top level', m.layout[block.id] && [m.layout[block.id]!.x, m.layout[block.id]!.y]])

describe('removing a group', () => {
  it('never takes what is inside a group with it unless that is named too: it goes up to the nearest group that stays', () => {
    const next = removeElements(nested(), ['zone'], [])

    expect(where(next)).toEqual([
      ['vault', 'top level', [440, 140]],
      ['db', 'top level', [240, 160]],
      // Still inside the group that stayed, so still where it was relative to it.
      ['archive', 'vault', [20, 30]],
      ['svc', 'top level', [0, 0]],
    ])
    expect(next.edges.map((e) => e.id)).toEqual(['svc->db', 'db->archive'])
  })

  it('keeps going up past every group that is removed', () => {
    expect(where(removeElements(nested(), ['zone', 'vault'], []))).toEqual([
      ['db', 'top level', [240, 160]],
      ['archive', 'top level', [460, 170]],
      ['svc', 'top level', [0, 0]],
    ])
  })

  it('removes a group with everything in it when asked, and the connections and dismissed questions too', () => {
    const next = removeGroup(nested(), 'zone', false)

    expect(next.nodes.map((block) => block.id)).toEqual(['svc'])
    expect(next.edges).toEqual([])
    expect(next.layout).toEqual({ svc: { x: 0, y: 0, w: 200, h: 64 } })
    expect(next.dismissed).toEqual([])
  })

  it('opens a group: what is inside goes up one level and keeps its place on the canvas', () => {
    const next = removeGroup(nested(), 'zone', true)

    expect(where(next)).toEqual(where(removeElements(nested(), ['zone'], [])))
    expect(removeGroup(next, 'vault', true).nodes.map((block) => block.id)).toEqual(['db', 'archive', 'svc'])
  })

  it('opens several groups at once, from the outside in', () => {
    const next = ungroup(nested(), ['zone', 'vault'])

    expect(where(next)).toEqual([
      ['db', 'top level', [240, 160]],
      ['archive', 'top level', [460, 170]],
      ['svc', 'top level', [0, 0]],
    ])
  })

  it('moves what was inside up into the group around the one opened', () => {
    const next = ungroup(nested(), ['vault'])

    expect(where(next)).toEqual([
      ['zone', 'top level', [200, 100]],
      ['db', 'zone', [40, 60]],
      ['archive', 'zone', [260, 70]],
      ['svc', 'top level', [0, 0]],
    ])
  })

  it('changes nothing for a block that is not there', () => {
    const m = nested()

    expect(removeGroup(m, 'nowhere', true)).toBe(m)
    expect(ungroup(m, ['svc'])).toBe(m)
  })
})

describe('adding into a group', () => {
  it('puts a new block inside the group its middle is dropped in', () => {
    const zoned = addGroup(emptyModel(), { x: 200, y: 100 })
    const next = addBlock(zoned, 'service', { x: 300, y: 180 }, packs)

    expect(next.nodes.at(-1)).toMatchObject({ id: 'svc1', parent: 'grp1' })
    expect(next.layout.svc1).toEqual({ x: 100, y: 80, w: 300, h: 64 })
  })

  it('adds an empty group in place of a block, at the larger size', () => {
    const next = addBlock(emptyModel(), 'group', { x: 0, y: 600 }, packs)

    expect(next.nodes).toEqual([{ id: 'grp1', type: 'group', name: 'Group 1', props: { kind: 'generic' } }])
    expect(next.layout).toEqual({ grp1: { x: 0, y: 600, w: 480, h: 320 } })
  })
})

describe('setDismissed', () => {
  const dismissedOnce = model([node('a', 'service')], [], ['core-no-timeout:a'])

  it('adds the key of a finding', () => {
    expect(setDismissed(model([node('a', 'service')]), 'core-no-timeout:a', true).dismissed).toEqual(['core-no-timeout:a'])
  })

  it('does not add the same key twice', () => {
    expect(setDismissed(dismissedOnce, 'core-no-timeout:a', true).dismissed).toEqual(['core-no-timeout:a'])
  })

  it('takes the key away again', () => {
    expect(setDismissed(dismissedOnce, 'core-no-timeout:a', false).dismissed).toEqual([])
  })
})

describe('a block from a pack that extends a core block', () => {
  const records: PackManifest = {
    id: 'records',
    name: 'Records',
    version: '1.0.0',
    description: '',
    palette: [{ type: 'records', label: 'Patient records', icon: 'records', colour: '#333333', category: 'Data', extends: 'database', defaults: { sealed: true }, props: [] }],
  }

  it('starts with the defaults of the core block and its own, and borrows the core block short id', () => {
    const next = addBlock(emptyModel(), 'records', { x: 0, y: 0 }, [core, records])

    expect(next.nodes).toEqual([{ id: 'db1', type: 'records', name: 'Patient records 1', props: { replicas: 1, backups: false, stateful: true, sealed: true } }])
  })
})

describe('setPackActive', () => {
  const privacy = { id: 'privacy', version: '1.0.0' }
  const coreOnly = { id: 'core', version: '1.0.0' }

  it('lists a pack that is switched on after core, with its version', () => {
    expect(setPackActive(emptyModel(), privacy, true).packs).toEqual([coreOnly, privacy])
  })

  it('changes nothing for core, which is always on', () => {
    const drawn = addBlock(emptyModel(), 'service', { x: 0, y: 0 }, [core])

    expect(setPackActive(drawn, 'core', false)).toBe(drawn)
    expect(setPackActive(drawn, 'core', true)).toBe(drawn)
  })

  it('takes the version that is installed when a pack is switched on again', () => {
    const older = setPackActive(emptyModel(), { ...privacy, version: '0.9.0' }, true)

    expect(setPackActive(older, privacy, true).packs).toEqual([coreOnly, privacy])
  })

  it('keeps the other packs and core, and keeps core when the last other one is switched off', () => {
    const both = setPackActive(setPackActive(emptyModel(), privacy, true), { id: 'other', version: '2.0.0' }, true)

    expect(both.packs).toEqual([coreOnly, privacy, { id: 'other', version: '2.0.0' }])
    const privacyOff = setPackActive(both, privacy, false)
    expect(privacyOff.packs).toEqual([coreOnly, { id: 'other', version: '2.0.0' }])

    const allOff = setPackActive(setPackActive(both, 'privacy', false), 'other', false)
    expect(allOff).toEqual(emptyModel())
    expect(allOff.packs).toEqual([coreOnly])
  })

  it('leaves the blocks, their properties and the view alone', () => {
    const drawn = addBlock(addBlock(emptyModel(), 'records', { x: 0, y: 0 }, [core]), 'service', { x: 300, y: 0 }, [core])

    expect(setPackActive(drawn, privacy, true)).toEqual({ ...drawn, packs: [coreOnly, privacy] })
  })

  it('keeps the version a file gave core', () => {
    const fromFile = { ...emptyModel(), packs: [{ id: 'core', version: '0.1.0' }] }

    expect(setPackActive(fromFile, privacy, true).packs).toEqual([{ id: 'core', version: '0.1.0' }, privacy])
  })
})

describe('updateEdge', () => {
  const linked = model([node('svc', 'service'), node('db', 'database'), node('cache', 'cache')], [edge('svc', 'db', { call: 'async' })])

  it('moves an end of a connection to another block', () => {
    expect(updateEdge(linked, 'svc->db', { to: 'cache' })).toMatchObject({ edges: [{ id: 'svc->db', from: 'svc', to: 'cache', props: { call: 'async' } }] })
    expect(updateEdge(linked, 'svc->db', { from: 'cache' })).toMatchObject({ edges: [{ from: 'cache', to: 'db' }] })
    expect(updateEdge(linked, 'svc->db', { from: 'db', to: 'svc' })).toMatchObject({ edges: [{ from: 'db', to: 'svc' }] })
  })

  it('leaves the ends alone when one would be a block that is not there, or the block at the other end', () => {
    expect(updateEdge(linked, 'svc->db', { to: 'nowhere' })).toBe(linked)
    expect(updateEdge(linked, 'svc->db', { to: 'svc' })).toBe(linked)
    expect(updateEdge(linked, 'svc->db', { from: 'db' })).toBe(linked)
    expect(updateEdge(linked, 'gone', { to: 'cache' })).toBe(linked)
  })

  it('sets how the connection is drawn, and leaves that out again when it goes back to the usual way', () => {
    const curved = updateEdge(linked, 'svc->db', { line: 'curved' })
    expect(curved.edges[0]?.line).toBe('curved')
    expect(updateEdge(curved, 'svc->db', { line: null }).edges[0]).toEqual(linked.edges[0])
  })

  it('keeps a label trimmed, and leaves it out when nothing is left of it', () => {
    const labelled = updateEdge(linked, 'svc->db', { label: '  order events ' })
    expect(labelled.edges[0]?.label).toBe('order events')
    expect(updateEdge(labelled, 'svc->db', { label: '   ' }).edges[0]).toEqual(linked.edges[0])
  })

  it('changes properties at the same time when asked', () => {
    expect(updateEdge(linked, 'svc->db', { props: { retries: 2 }, label: 'orders' }).edges[0]).toMatchObject({ label: 'orders', props: { call: 'async', retries: 2 } })
  })
})

describe('emptyModel', () => {
  it('is a valid diagram with nothing in it but the pack that is always on', () => {
    expect(emptyModel()).toEqual({ version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] })
  })
})

describe('setDismissalNote', () => {
  it('keeps one reason beside the question it was given to, and takes it away when it is emptied', () => {
    const m = model([node('svc1', 'service')], [], ['core-single-instance-service:svc1'])

    const noted = setDismissalNote(m, 'core-single-instance-service:svc1', 'Accepted risk: traffic stays inside the cluster.')
    expect(noted.dismissalNotes).toEqual({ 'core-single-instance-service:svc1': 'Accepted risk: traffic stays inside the cluster.' })

    const second = setDismissalNote(noted, 'core-cache-no-expiry:cache1', 'Warming happens at deploy time.')
    expect(second.dismissalNotes).toEqual({
      'core-single-instance-service:svc1': 'Accepted risk: traffic stays inside the cluster.',
      'core-cache-no-expiry:cache1': 'Warming happens at deploy time.',
    })

    const emptied = setDismissalNote(second, 'core-single-instance-service:svc1', '   ')
    expect(emptied.dismissalNotes).toEqual({ 'core-cache-no-expiry:cache1': 'Warming happens at deploy time.' })

    // A diagram that has no notes yet takes its first one.
    expect(setDismissalNote(m, 'core-cache-no-expiry:cache1', 'Warming happens at deploy time.').dismissalNotes).toEqual({
      'core-cache-no-expiry:cache1': 'Warming happens at deploy time.',
    })
  })
})

describe('evidence', () => {
  const kept = { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }

  it('drops a confirmation when its value changes, and keeps the origin', () => {
    const before = model([{ ...node('svc', 'service', { instances: 1 }), evidence: { instances: kept, ttlSeconds: { origin: 'generated' as const, confirmedBy: 'Ada' } } }])

    const after = updateBlock(before, 'svc', { props: { instances: 2 } })

    expect(after.nodes[0]?.evidence?.instances).toEqual({ origin: 'inferred' })
    // A confirmation of another property, whose value did not change, stays.
    expect(after.nodes[0]?.evidence?.ttlSeconds).toEqual({ origin: 'generated', confirmedBy: 'Ada' })
  })

  it('confirms one property without changing its origin', () => {
    const before = model([{ ...node('svc', 'service'), evidence: { instances: { origin: 'inferred' as const } } }])

    const after = confirmEvidence(before, 'svc', 'instances', 'Ada', '2026-12-18T00:00:00Z')

    expect(after.nodes[0]?.evidence?.instances).toEqual({ origin: 'inferred', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' })
  })

  it('drops a connection property confirmation when that property changes', () => {
    const before = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), evidence: { retries: kept } }])

    const after = updateConnection(before, 'a->b', { retries: 3 })

    expect(after.edges[0]?.evidence?.retries).toEqual({ origin: 'inferred' })
  })

  it('keeps a confirmation when the same value is written again', () => {
    const before = model([{ ...node('svc', 'service', { instances: 1 }), evidence: { instances: kept } }])

    const after = updateBlock(before, 'svc', { props: { instances: 1 } })

    expect(after.nodes[0]?.evidence?.instances).toEqual(kept)
  })

  it('drops the evidence of a property that was removed', () => {
    const before = model([{ ...node('svc', 'service', { ttlSeconds: 60 }), evidence: { ttlSeconds: kept } }])

    const after = updateBlock(before, 'svc', { removeProps: ['ttlSeconds'] })

    expect(after.nodes[0]?.evidence).toBeUndefined()
  })

  it('drops a connection confirmation through updateEdge too', () => {
    const before = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), evidence: { retries: kept } }])

    const after = updateEdge(before, 'a->b', { props: { retries: 2 } })

    expect(after.edges[0]?.evidence?.retries).toEqual({ origin: 'inferred' })
  })

  it('drops the confirmation of call when interaction rewrites it', () => {
    const before = model(
      [node('a', 'service'), node('b', 'database')],
      [{ ...edge('a', 'b'), props: { interaction: 'call', call: 'sync' }, evidence: { call: kept } }],
    )

    const after = updateConnection(before, 'a->b', { interaction: 'sends' })

    expect(after.edges[0]?.props.call).toBe('async')
    expect(after.edges[0]?.evidence?.call).toEqual({ origin: 'inferred' })
  })
})
