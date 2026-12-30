import { beforeEach, describe, expect, it } from 'vitest'
import type { PackManifest } from '../packs/types.ts'
import { createRegistry } from '../packs/registry.ts'
import { model, node } from '../testing/fixtures.ts'
import { counted } from '../model/notes.ts'
import { overlapsOf } from '../model/overlaps.ts'
import { starters } from '../packs/gcpDataLake/starters.ts'
import { dropIn } from './starters.ts'
import { questionKey, mergeFindings } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import { HISTORY_LIMIT } from './history.ts'
import { core } from '../packs/core/manifest.ts'
import { importDiagram, bundleText } from '../io/importExport.ts'
import { systemFromOutline } from '../model/fromOutline.ts'
import { parseModel } from '../model/validate.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
})

const now = () => useDiagram.getState()

describe('the diagram store', () => {
  it('starts as an empty diagram with nothing to undo or redo', () => {
    expect(now().model.nodes).toEqual([])
    expect(now().findings).toEqual([])
    expect(now().history).toEqual({ past: [], future: [] })
  })

  it('keeps all twenty custom types on reopen and leaves history alone at the limit', async () => {
    const archive = (i: number) => ({ type: 'archive' + i, label: 'Archive ' + i, extends: 'database', category: 'Data', colour: '#4F6BED' })
    for (let i = 1; i <= 20; i++) expect(now().defineBlockType(archive(i))).toEqual([])
    const { model: full, history } = now()
    expect(full.blocks).toHaveLength(20)
    expect(now().defineBlockType(archive(21))).toHaveLength(1)
    expect(now().model).toBe(full)
    expect(now().history).toBe(history)
    const reopened = await parseModel(JSON.parse(JSON.stringify(now().model)), [core])
    expect(reopened.ok && reopened.model.blocks).toEqual(full.blocks)

    now().removeBlockType('archive1', 'plain')
    expect(now().defineBlockType(archive(21))).toEqual([])
    expect(now().model.blocks).toHaveLength(20)
    expect(now().model.blocks?.at(-1)).toEqual(archive(21))
  })

  it('changes a defined block type in one undo step, and records nothing when nothing changed', async () => {
    const ledger = { type: 'ledger', label: 'Payment ledger', extends: 'service', category: 'Payments', colour: '#4F6BED' }
    now().defineBlockType(ledger)
    const id = now().addBlock('ledger', { x: 0, y: 0 })
    now().updateBlock(id, { props: { instances: 3 } })
    const before = now().model
    const { history } = now()

    // The label changes and a property is added; the id stays.
    now().redefineBlockType({ ...ledger, label: 'Settlement ledger', props: [{ key: 'settlesIn', label: 'Settles in', type: 'text' }] })
    expect(now().model.blocks).toEqual([{ ...ledger, label: 'Settlement ledger', props: [{ key: 'settlesIn', label: 'Settles in', type: 'text' }] }])
    expect(now().model.nodes).toEqual(before.nodes)
    expect(now().packs.at(-1)?.palette?.[0]?.label).toBe('Settlement ledger')
    expect(now().history.past).toHaveLength(history.past.length + 1)
    expect(now().history.past.at(-1)).toBe(before)

    // Saving the same entry again is not a step.
    now().redefineBlockType(now().model.blocks![0]!)
    expect(now().history.past).toHaveLength(history.past.length + 1)

    now().undo()
    expect(now().model).toBe(before)
    now().redo()
    expect(now().model.blocks?.[0]?.label).toBe('Settlement ledger')

    const reopened = await parseModel(JSON.parse(JSON.stringify(now().model)), [core])
    expect(reopened.ok && reopened.model.nodes[0]?.props.instances).toBe(3)
  })

  it('undoes and redoes the shape with its type', () => {
    const ledger = { type: '__proto__', label: 'Ledger', extends: 'database', category: 'Data', colour: '#4F6BED' }
    now().defineBlockType(ledger, 'cylinder')
    const defined = now().model
    expect(defined.blocks).toEqual([ledger])
    expect(Object.entries(defined.blockShapes ?? {})).toEqual([['__proto__', 'cylinder']])
    now().undo()
    expect(now().model.blocks).toBeUndefined()
    expect(now().model.blockShapes).toBeUndefined()
    now().redo()
    expect(now().model).toBe(defined)
    now().redefineBlockType(ledger, 'hexagon')
    const edited = now().model
    expect(Object.entries(edited.blockShapes ?? {})).toEqual([['__proto__', 'hexagon']])
    now().undo()
    expect(now().model).toBe(defined)
    now().redo()
    expect(now().model).toBe(edited)
    now().removeBlockType(ledger.type, 'plain')
    expect(now().model.blocks).toBeUndefined()
    expect(now().model.blockShapes).toBeUndefined()
    now().undo()
    expect(now().model).toBe(edited)
    now().redefineBlockType(ledger, 'card')
    expect(now().model.blockShapes).toBeUndefined()
  })

  it('asks the rules again after every change', () => {
    now().addBlock('service', { x: 0, y: 0 })
    expect(now().findings).toEqual([])

    // A new database says it has one replica and no backups, and is asked about both.
    now().addBlock('database', { x: 320, y: 0 })
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup'])

    now().addConnection('svc1', 'db1')
    // A new connection has no timeout chosen yet. That is asked about gently, so it comes after the firm questions.
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-no-timeout', 'core-single-instance-service', 'core-db-no-backup', 'core-db-no-cache'])
    expect(now().findings.find((f) => f.ruleId === 'core-no-timeout')?.severity).toBe('warn')

    // Saying there is no timeout on purpose makes the same question firm.
    now().updateConnection('e1', { timeoutMs: 0 })
    expect(now().findings.map((f) => [f.ruleId, f.severity])).toEqual([
      ['core-no-timeout', 'high'],
      ['core-db-no-replica', 'high'],
      ['core-single-instance-service', 'warn'],
      ['core-db-no-backup', 'warn'],
      ['core-db-no-cache', 'warn'],
    ])

    now().updateConnection('e1', { timeoutMs: 2000 })
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-single-instance-service', 'core-db-no-backup', 'core-db-no-cache'])

    now().updateBlock('db1', { props: { replicas: 3 } })
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-single-instance-service', 'core-db-no-backup', 'core-db-no-cache'])
  })

  it('says which block it added, so the canvas can select it', () => {
    expect(now().addBlock('database', { x: 0, y: 0 })).toBe('db1')
    expect(now().addBlock('database', { x: 300, y: 0 })).toBe('db2')
  })

  it('says which connection it appended, and nothing when the two are already joined', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 300, y: 0 })
    const id = now().addConnection('svc1', 'db1')
    expect(id).toBeTypeOf('string')
    expect(now().model.edges.some((edge) => edge.id === id)).toBe(true)
    expect(now().addConnection('svc1', 'db1')).toBeUndefined()
    // The refused second join has said its piece into the ui store the file shares, and an identical message
    // later would stand in its place instead of being added. Nothing here reads it, so it is taken back.
    useUi.setState({ toasts: [] })
  })

  it('undoes and redoes adding a block', () => {
    now().addBlock('service', { x: 0, y: 0 })

    now().undo()
    expect(now().model.nodes).toEqual([])

    now().redo()
    expect(now().model.nodes.map((n) => n.id)).toEqual(['svc1'])
  })

  it('undoes and redoes a property change', () => {
    now().addBlock('database', { x: 0, y: 0 })
    now().updateBlock('db1', { props: { replicas: 3 } })

    now().undo()
    expect(now().model.nodes[0]?.props.replicas).toBe(1)
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup'])

    now().redo()
    expect(now().model.nodes[0]?.props.replicas).toBe(3)
    // The question about backups is not about replicas, so it stays.
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-backup'])
  })

  it('confirms a guessed value as one undo step, and an edit drops the confirmation', async () => {
    useDiagram.setState(createInitialState(), true)
    await now().open(model([{ ...node('svc', 'service', { instances: 2 }), evidence: { instances: { origin: 'inferred', tool: 'outline import' } } }], []))
    useUi.setState({ author: 'Ada' })
    const guessed = () => now().model.nodes[0]?.evidence?.instances
    const asked = () => now().findings.some((finding) => finding.ruleId === 'core-unconfirmed-evidence')
    expect(asked()).toBe(true)

    now().confirmEvidence('svc', 'instances')
    expect(now().history.past.length).toBe(1)
    expect(asked()).toBe(false)

    now().undo()
    expect(guessed()?.confirmedBy).toBeUndefined()
    now().redo()
    expect(guessed()?.confirmedBy).toBe('Ada')

    // Changing the value is a new fact, so the confirmation given for the old one goes with it.
    now().updateBlock('svc', { props: { instances: 3 } })
    expect(guessed()?.confirmedBy).toBeUndefined()
    now().undo()
    expect(guessed()?.confirmedBy).toBe('Ada')
  })

  it('round-trips confirmed deployment settings and leaves other settings unknown', async () => {
    const built = systemFromOutline('Client app\n  Orders API\n    Real-time stream\n    Billing API', [core], ['', 'service', 'unclassified'])
    if (!built.ok) throw new Error(built.trouble)
    await now().open(built.model)
    now().updateBlock('svc1', { props: { instances: 1 } })
    now().confirmEvidence('svc1', 'instances')
    expect(now().model.nodes[1]?.props).toEqual({ instances: 1 })
    expect(now().model.nodes[1]?.evidence?.instances?.confirmedBy).toBeDefined()
    expect(now().model.nodes[1]?.evidence?.stateless).toBeUndefined()
    now().confirmEvidence('svc1', 'stateless')
    now().updateBlock('svc1', { props: { stateless: false } })
    expect(now().model.nodes[1]?.evidence?.instances?.confirmedBy).toBeDefined()
    expect(now().model.nodes[1]?.evidence?.stateless?.confirmedBy).toBeUndefined()
    now().undo()
    expect(now().model.nodes[1]?.props.stateless).toBe(true)
    now().undo()
    expect(now().model.nodes[1]?.props.stateless).toBeUndefined()

    const document = { id: 'outline', name: 'Deployment', savedAt: 1, model: now().model, viewport: { x: 0, y: 0, zoom: 1 }, parent: null, systemId: 'outline' }
    const restored = await importDiagram(bundleText([document]))
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(restored.model.nodes).toEqual(now().model.nodes)
    expect(restored.model.edges).toEqual(now().model.edges)
  })

  it('says a confirmation was made by someone when no name is remembered', async () => {
    useDiagram.setState(createInitialState(), true)
    await now().open(model([{ ...node('svc', 'service', { instances: 2 }), evidence: { instances: { origin: 'inferred' } } }], []))
    useUi.setState({ author: '' })

    now().confirmEvidence('svc', 'instances')

    expect(now().model.nodes[0]?.evidence?.instances?.confirmedBy).toBe('Someone')
  })

  it('sets a property on several blocks and connections at once, as one undo step', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('cache', { x: 320, y: 0 })
    now().addBlock('database', { x: 640, y: 0 })
    now().addConnection('svc1', 'db1')
    now().addConnection('cache1', 'db1')

    now().setProperties(['svc1', 'cache1'], ['e1', 'e2'], { instances: 5, timeoutMs: 2000 }, [])

    expect(now().model.nodes.map((n) => n.props.instances)).toEqual([5, 5, undefined])
    expect(now().model.edges.map((e) => e.props.timeoutMs)).toEqual([2000, 2000])

    now().setProperties(['svc1', 'cache1'], [], {}, ['instances'])
    expect(now().model.nodes.map((n) => n.props.instances)).toEqual([undefined, undefined, undefined])
    now().undo()
    expect(now().model.nodes.map((n) => n.props.instances)).toEqual([5, 5, undefined])
    now().undo()
    expect(now().model.nodes.map((n) => n.props.instances)).toEqual([undefined, 1, undefined])
  })

  it('lines blocks up, stacks them and locks them, each as one undo step', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('service', { x: 300, y: 40 })
    now().addBlock('service', { x: 600, y: 90 })

    now().alignBlocks(['svc1', 'svc2', 'svc3'], 'top')
    expect(now().model.nodes.map((n) => now().model.layout[n.id]?.y)).toEqual([0, 0, 0])
    now().undo()
    expect(now().model.nodes.map((n) => now().model.layout[n.id]?.y)).toEqual([0, 40, 90])

    now().orderBlocks(['svc1'], 'front')
    expect(now().model.nodes.map((n) => n.id)).toEqual(['svc2', 'svc3', 'svc1'])
    now().undo()
    expect(now().model.nodes.map((n) => n.id)).toEqual(['svc1', 'svc2', 'svc3'])

    now().setLocked(['svc2', 'svc3'], true)
    expect(now().model.nodes.map((n) => n.locked)).toEqual([undefined, true, true])
    now().undo()
    expect(now().model.nodes.map((n) => n.locked)).toEqual([undefined, undefined, undefined])
  })

  it('does not make an undo step out of a change that leaves the diagram as it was', () => {
    now().addBlock('database', { x: 0, y: 0 })
    now().updateBlock('db1', { props: { replicas: 1 } })

    now().undo()
    expect(now().model.nodes).toEqual([])
  })

  it('undoes and redoes connecting two blocks', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')

    now().undo()
    expect(now().model.edges).toEqual([])
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup'])

    now().redo()
    expect(now().model.edges.map((e) => e.id)).toEqual(['e1'])
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-no-timeout', 'core-single-instance-service', 'core-db-no-backup', 'core-db-no-cache'])
  })

  it('undoes and redoes deleting a block, together with the connections that touched it', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')
    now().removeElements(['svc1'], [])

    expect(now().model.nodes.map((n) => n.id)).toEqual(['db1'])
    expect(now().model.edges).toEqual([])

    now().undo()
    expect(now().model.nodes.map((n) => n.id)).toEqual(['svc1', 'db1'])
    expect(now().model.edges.map((e) => e.id)).toEqual(['e1'])
  })

  it('counts a question answered with a comment as no longer asked, and undo brings it back', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')
    const asked = mergeFindings(now().findings)[0]!
    const before = now().findings.map((f) => findingKey(f))

    now().addComment(questionKey(asked), 'Asha', 'Because upstream retries cover it.')

    expect(now().findings.map((f) => findingKey(f))).toEqual(before.filter((key) => !asked.findings.map(findingKey).includes(key)))

    // The card knows the answer it shows, and takes that comment away by its id.
    const answer = now().model.comments?.find((comment) => comment.target === questionKey(asked))
    if (!answer) throw new Error('The answer was not kept.')
    now().removeComment(answer.id)
    expect(now().findings.map((f) => findingKey(f))).toEqual(before)
  })

  it('keeps an answer given under an older evidence question key', async () => {
    const legacy = `core:core-unconfirmed-evidence:warn:instances was inferred by outline import with confidence 0.6, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const stable = `core:core-unconfirmed-evidence:warn:instances was inferred, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const parsed = await parseModel(
      {
        ...model([{ ...node('svc', 'service', { instances: 1 }), evidence: { instances: { origin: 'inferred', tool: 'outline import' } } }]),
        comments: [{ id: 'c1', target: legacy, author: 'Ada', at: '2026-12-18T00:00:00Z', text: 'Checked.' }],
      },
      [core],
    )
    if (!parsed.ok) throw new Error(parsed.errors.join('; '))

    await now().open(parsed.model)

    expect(now().model.comments?.[0]?.target).toBe(stable)
    // The answer still hides the question, so opening an old file does not ask it again.
    expect(now().findings.some((finding) => finding.ruleId === 'core-unconfirmed-evidence')).toBe(false)
  })

  it('runs the rules and fills the palette with the blocks the drawing defines', async () => {
    const defined = { ...now().model, blocks: [{ type: 'paymentService', label: 'Payment service', colour: '#4F6BED', category: 'Payments', extends: 'service', defaults: { instances: 1 } }] }
    await now().open(defined)
    now().addBlock('paymentService', { x: 0, y: 0 })
    const balancer = now().addBlock('load-balancer', { x: 320, y: 0 })
    now().addConnection(balancer, 'svc1')

    // A block of the drawing's own kind is asked what the kind it extends is asked.
    expect(now().findings.map((f) => f.ruleId)).toContain('core-single-instance-service')
    expect(now().packs.some((pack) => pack.id === 'custom')).toBe(true)
    // And the file still carries the packs it was drawn with, not the one made up for it.
    expect(now().model.packs).toEqual([{ id: 'core', version: expect.any(String) }])
  })

  it('tidies the drawing in one undo step, and leaves a locked block where it was', async () => {
    now().addBlock('load-balancer', { x: 0, y: 0 })
    now().addBlock('service', { x: 40, y: 40 })
    now().addBlock('database', { x: 80, y: 80 })
    now().addConnection('svc1', 'db1')
    now().addConnection('lb1', 'svc1')
    now().updateBlock('db1', { locked: true })
    const before = now().model.layout['db1']
    const steps = now().history.past.length

    await now().tidy('right')

    expect(now().model.layout['db1']).toEqual(before)
    expect(now().history.past.length).toBe(steps + 1)
    const svc = now().model.layout['svc1']!
    expect(svc.x).not.toBe(40) // it moved
    expect(now().findings.length).toBeGreaterThan(0) // the rules still read it
    now().undo()
    expect(now().model.layout['svc1']).toEqual({ x: 40, y: 40, w: 300, h: 64 })
  })

  it('adds, changes and takes away a comment, one undo step each', () => {
    now().addBlock('database', { x: 0, y: 0 })

    const steps = now().history.past.length
    now().addComment('db1', 'Asha', 'Do we need a read replica before launch?')
    expect(now().model.comments).toEqual([{ id: 'c1', target: 'db1', author: 'Asha', at: now().model.comments?.[0]?.at, text: 'Do we need a read replica before launch?' }])
    expect(now().history.past.length).toBe(steps + 1)

    now().updateComment('c1', 'The vendor guarantees failover, so no.')
    expect(now().model.comments?.[0]?.text).toBe('The vendor guarantees failover, so no.')
    expect(now().history.past.length).toBe(steps + 2)

    now().removeComment('c1')
    expect('comments' in now().model).toBe(false)
    expect(now().history.past.length).toBe(steps + 3)

    now().undo()
    now().undo()
    now().undo()
    expect('comments' in now().model).toBe(false)
  })

  it('undoes and redoes putting a question aside', () => {
    now().addBlock('database', { x: 0, y: 0 })
    now().setDismissed('core-db-no-replica:db1', true)
    // The question about backups is another one, and stays.
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-backup'])

    now().undo()
    expect(now().model.dismissed).toEqual([])
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup'])
  })

  it('puts a whole question aside in one step, and one undo brings it back', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')
    const asked = now().findings.map((f) => findingKey(f))
    expect(asked.length).toBeGreaterThan(1)
    const steps = now().history.past.length

    now().setDismissed(asked, true)
    expect(now().findings).toEqual([])
    expect(now().model.dismissed).toEqual(asked)
    expect(now().history.past.length).toBe(steps + 1)

    now().undo()
    expect(now().model.dismissed).toEqual([])
    expect(now().findings.map((f) => findingKey(f))).toEqual(asked)
  })

  it('records a drag as one step', () => {
    now().addBlock('service', { x: 0, y: 0 })
    const before = now().model

    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 50, y: 50 }])
    now().gestureMove([{ id: 'svc1', x: 120, y: 80 }])
    now().endGesture()

    expect(now().model.layout.svc1).toMatchObject({ x: 120, y: 80 })
    expect(now().history.past).toHaveLength(2)

    now().undo()
    expect(now().model).toBe(before)
  })

  it('does not record a drag that ends where it started', () => {
    now().addBlock('service', { x: 0, y: 0 })

    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 40, y: 0 }])
    now().gestureMove([{ id: 'svc1', x: 0, y: 0 }])
    now().endGesture()

    expect(now().history.past).toHaveLength(1)
  })

  it('keeps a drag that is still open, and a change made during it, as two steps', () => {
    now().addBlock('service', { x: 0, y: 0 })

    // A block moved with the arrow keys is still "being moved" for a moment, in case the key repeats.
    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 50, y: 50 }])
    now().addBlock('database', { x: 300, y: 0 })

    expect(now().gesture).toBeNull()
    expect(now().history.past).toHaveLength(3)

    now().undo()
    expect(now().model.nodes.map((n) => n.id)).toEqual(['svc1'])
    now().undo()
    expect(now().model.layout.svc1).toMatchObject({ x: 0, y: 0 })
    now().endGesture()
  })

  it('settles several block heights in one store update and skips removed blocks', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    const updates: number[] = []
    const unsubscribe = useDiagram.subscribe(() => updates.push(1))
    try {
      now().settleBlocks(new Map([['svc1', 96], ['db1', 104], ['missing', 80]]))
    } finally {
      unsubscribe()
    }
    expect(updates).toHaveLength(1)
    expect(now().model.layout.svc1?.h).toBe(96)
    expect(now().model.layout.db1?.h).toBe(104)
    expect(now().model.layout.missing).toBeUndefined()
  })

  it('records a resize as one step', () => {
    now().addBlock('service', { x: 0, y: 0 })

    now().beginGesture()
    now().gestureResize('svc1', { w: 240, h: 90 })
    now().gestureResize('svc1', { w: 280, h: 100 })
    now().endGesture()

    expect(now().history.past).toHaveLength(2)
    expect(now().model.layout.svc1).toEqual({ x: 0, y: 0, w: 280, h: 100 })

    now().undo()
    expect(now().model.layout.svc1).toEqual({ x: 0, y: 0, w: 300, h: 64 })
  })

  it('forgets the redo path when something new changes', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().undo()
    expect(now().history.future).toHaveLength(1)

    now().addBlock('database', { x: 0, y: 0 })
    expect(now().history.future).toEqual([])
  })

  it('replaces the whole diagram as one undoable step', async () => {
    now().addBlock('service', { x: 0, y: 0 })
    const before = now().model

    await now().replace(model([node('db9', 'database', { replicas: 5, backups: true })]))
    expect(now().model.nodes.map((n) => n.id)).toEqual(['db9'])
    expect(now().findings).toEqual([])

    now().undo()
    expect(now().model).toBe(before)
  })

  it('opens a diagram as if it had always been there, with nothing to undo', async () => {
    now().addBlock('service', { x: 0, y: 0 })

    await now().open(model([node('db9', 'database', { replicas: 5, backups: true })]))

    expect(now().model.nodes.map((n) => n.id)).toEqual(['db9'])
    expect(now().findings).toEqual([])
    expect(now().history).toEqual({ past: [], future: [] })
  })

  it('keeps only the most recent 100 steps', () => {
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) now().addBlock('service', { x: i * 10, y: 0 })
    expect(now().model.nodes).toHaveLength(HISTORY_LIMIT + 20)

    for (let i = 0; i < HISTORY_LIMIT; i++) now().undo()

    expect(now().model.nodes).toHaveLength(20)
    now().undo()
    expect(now().model.nodes).toHaveLength(20)
  })
})

describe('copying, pasting and duplicating', () => {
  const drawn = () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')
  }

  it('copies what is named, with the connections between it', () => {
    drawn()

    const clip = now().copy(['svc1', 'db1'])

    expect(clip.nodes.map((n) => n.id)).toEqual(['svc1', 'db1'])
    expect(clip.edges.map((e) => e.id)).toEqual(['e1'])
    expect(now().history.past).toHaveLength(3)
  })

  it('pastes it back with new ids, as one undo step', () => {
    drawn()
    const before = now().model

    const result = now().paste(now().copy(['svc1', 'db1']))

    expect(result.nodeIds).toEqual(['svc2', 'db2'])
    expect(result.edgeIds).toEqual(['e2'])
    expect(now().model.nodes.map((n) => n.id)).toEqual(['svc1', 'db1', 'svc2', 'db2'])
    expect(now().model.edges.map((e) => [e.from, e.to])).toEqual([
      ['svc1', 'db1'],
      ['svc2', 'db2'],
    ])
    expect(now().model.layout.svc2).toMatchObject({ x: 20, y: 20 })
    expect(now().history.past).toHaveLength(4)

    now().undo()
    expect(now().model).toBe(before)
  })

  it('pastes at a point when one is given', () => {
    drawn()

    const result = now().paste(now().copy(['svc1']), { x: 1000, y: 500 })

    expect(now().model.layout[result.nodeIds[0] ?? '']).toMatchObject({ x: 1000, y: 500 })
  })

  it('changes nothing when there is nothing to paste', () => {
    drawn()
    const before = now().model

    expect(now().paste({ nodes: [], edges: [], layout: {} })).toEqual({ model: before, nodeIds: [], edgeIds: [] })
    expect(now().history.past).toHaveLength(3)
  })

  it('adds a block joined to another one in the same step', () => {
    now().addBlock('service', { x: 0, y: 0 })

    const id = now().addBlock('database', { x: 300, y: 0 }, 'svc1')

    expect(id).toBe('db1')
    expect(now().model.edges.map((e) => [e.from, e.to])).toEqual([['svc1', 'db1']])
    expect(now().history.past).toHaveLength(2)
    // The service runs as one instance and nothing calls it: asked about too, gently, in the same step.
    expect(now().findings.map((f) => f.ruleId)).toEqual(['core-db-no-replica', 'core-no-timeout', 'core-single-instance-service', 'core-db-no-backup', 'core-db-no-cache'])
  })

  it('duplicates the selection as one undo step, and asks the rules about the copies', () => {
    drawn()
    const before = now().model

    const result = now().duplicate(['db1'])

    expect(result.nodeIds).toEqual(['db2'])
    expect(now().findings.filter((f) => f.ruleId === 'core-db-no-replica').map((f) => f.targetId)).toEqual(['db1', 'db2'])
    expect(now().history.past).toHaveLength(4)

    now().undo()
    expect(now().model).toBe(before)
  })
})

/** A small pack whose one rule asks about every block, so it is easy to see when it is running. */
const privacy: PackManifest = {
  id: 'privacy',
  name: 'Privacy',
  version: '1.0.0',
  description: '',
  rules: [{ id: 'asks', severity: 'info', appliesTo: ['node'], question: 'Why?', why: 'Because.' }],
}
const copy: PackManifest = { ...privacy, id: 'privacy-again', name: 'Privacy again' }
const installed = (...packs: PackManifest[]) => createRegistry(packs.map((pack) => ({ folder: pack.id, load: () => Promise.resolve(pack) })))

describe('groups', () => {
  /* A group at (200, 100), 480 by 320, with a database inside it at (300, 200), and a service outside. */
  const zoned = () => {
    now().addBlock('group', { x: 200, y: 100 })
    now().addBlock('database', { x: 300, y: 200 })
    now().addBlock('service', { x: 0, y: 0 })
  }
  const placed = () =>
    now().model.nodes.map((block) => {
      const { x, y } = now().model.layout[block.id] ?? { x: 0, y: 0 }
      return [block.id, block.parent ?? 'top level', x, y]
    })

  it('puts a new block inside the group its middle is dropped in', () => {
    zoned()

    expect(now().model.nodes.find((block) => block.id === 'db1')?.parent).toBe('grp1')
    expect(now().model.layout.db1).toEqual({ x: 100, y: 100, w: 200, h: 64 })
    expect(now().model.nodes.find((block) => block.id === 'svc1')?.parent).toBeUndefined()
  })

  it('draws a group round what is selected, selects that group, and undoes it as one step', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    useUi.setState({ selected: { nodes: ['svc1', 'db1'], edges: [] } })

    now().group(['svc1', 'db1'])

    expect(now().model.nodes.map((block) => [block.id, block.type, block.parent])).toEqual([
      ['grp1', 'group', undefined],
      ['svc1', 'service', 'grp1'],
      ['db1', 'database', 'grp1'],
    ])
    expect(useUi.getState().selected.nodes).toEqual(['grp1'])

    now().undo()

    expect(now().model.nodes.map((block) => [block.id, block.parent])).toEqual([
      ['svc1', undefined],
      ['db1', undefined],
    ])
  })

  it('changes nothing when asked to group nothing', () => {
    zoned()
    const before = now().model

    now().group([])

    expect(now().model).toBe(before)
  })

  it('takes a group away and leaves its blocks where they are', () => {
    zoned()

    now().ungroup(['grp1'])

    expect(placed()).toEqual([
      ['db1', 'top level', 300, 200],
      ['svc1', 'top level', 0, 0],
    ])
  })

  it('removes a group alone, keeping its contents, or with its contents when asked', () => {
    zoned()
    now().addConnection('svc1', 'db1')

    now().removeWithContents(['grp1'], [])

    expect(now().model.nodes.map((block) => block.id)).toEqual(['svc1'])
    expect(now().model.edges).toEqual([])

    now().undo()
    now().removeElements(['grp1'], [])

    expect(placed()).toEqual([
      ['db1', 'top level', 300, 200],
      ['svc1', 'top level', 0, 0],
    ])
    expect(now().model.edges.map((link) => link.id)).toEqual(['e1'])
  })

  it('ends a drag with the block in the group it landed in, as part of the same undo step', () => {
    zoned()

    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 300, y: 180 }])
    now().gestureDrop('svc1', { x: 300, y: 180 })
    now().endGesture()

    expect(now().model.nodes.find((block) => block.id === 'svc1')?.parent).toBe('grp1')
    expect(now().model.layout.svc1).toEqual({ x: 100, y: 80, w: 300, h: 64 })
    // Three blocks added, then the drag.
    expect(now().history.past).toHaveLength(4)

    now().undo()

    expect(now().model.nodes.find((block) => block.id === 'svc1')?.parent).toBeUndefined()
    expect(now().model.layout.svc1).toEqual({ x: 0, y: 0, w: 300, h: 64 })
  })
})

describe('layers', () => {
  /* A layer holding a service at the left, and one holding a database at the right. */
  const banded = () => {
    now().addLayer()
    now().updateLayer('layer1', { name: 'Ingestion' })
    now().addLayer()
    now().updateLayer('layer2', { name: 'Storage' })
    now().addBlock('service', { x: 100, y: 100 })
    now().addBlock('database', { x: 700, y: 100 })
    now().setLayer('svc1', 'layer1')
    now().setLayer('db1', 'layer2')
  }
  const layersNow = () => (now().model.layers ?? []).map((layer) => [layer.id, layer.name, layer.order, layer.orientation])
  const layersOfBlocks = () => now().model.nodes.map((block) => block.layer ?? 'none')

  it('leaves a note out of the layers, let go where a band is as any block is', () => {
    banded()
    // Where the service is, which is in the first band: a block let go there goes into that layer.
    const id = now().addBlock('note', { x: 100, y: 100 })

    expect(now().model.nodes.find((block) => block.id === id)).not.toHaveProperty('layer')
  })

  beforeEach(() => {
    useUi.setState({ layersShown: true, layerFocus: null })
  })

  it('adds, renames, turns, moves and removes layers, each as one undo step', () => {
    banded()
    const before = now().history.past.length

    now().moveLayer('layer2', -1)
    expect(layersNow()).toEqual([
      ['layer2', 'Storage', 0, 'column'],
      ['layer1', 'Ingestion', 1, 'column'],
    ])
    now().updateLayer('layer2', { orientation: 'row' })
    expect(layersNow()[0]).toEqual(['layer2', 'Storage', 0, 'row'])
    expect(now().history.past).toHaveLength(before + 2)

    now().undo()
    now().undo()
    expect(layersNow()).toEqual([
      ['layer1', 'Ingestion', 0, 'column'],
      ['layer2', 'Storage', 1, 'column'],
    ])

    now().removeLayer('layer1')
    expect(layersOfBlocks()).toEqual(['none', 'layer2'])
    expect(now().history.past).toHaveLength(before + 1)

    // The last one takes the list away with it.
    now().removeLayer('layer2')
    expect('layers' in now().model).toBe(false)
    expect(layersOfBlocks()).toEqual(['none', 'none'])
  })

  it('forgets the highlight when its layer is removed', () => {
    banded()
    useUi.getState().setLayerFocus('layer1')

    now().removeLayer('layer1')

    expect(useUi.getState().layerFocus).toBeNull()
  })

  it('puts a new block in the layer whose band it lands in, when the bands are showing', () => {
    banded()
    now().addBlock('cache', { x: 720, y: 120 })

    expect(now().model.nodes.find((block) => block.id === 'cache1')?.layer).toBe('layer2')
  })

  it('leaves the layer of a new block alone when the bands are hidden', () => {
    banded()
    useUi.getState().setLayersShown(false)
    now().addBlock('cache', { x: 720, y: 120 })

    expect(now().model.nodes.find((block) => block.id === 'cache1')?.layer).toBeUndefined()
  })

  it('moves a dragged block into the band it lands in, and out of its layer when it lands in none', () => {
    banded()
    const before = now().history.past.length

    // From the left band into the right one.
    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 700, y: 120 }])
    now().gestureDrop('svc1', { x: 700, y: 120 }, true)
    now().endGesture()
    expect(layersOfBlocks()).toEqual(['layer2', 'layer2'])

    // Out of every band. The service no longer holds the left band open, so there is nothing there to land in.
    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 1500, y: 900 }])
    now().gestureDrop('svc1', { x: 1500, y: 900 }, true)
    now().endGesture()
    expect(layersOfBlocks()).toEqual(['none', 'layer2'])
    // The two drags.
    expect(now().history.past).toHaveLength(before + 2)

    now().undo()
    expect(layersOfBlocks()).toEqual(['layer2', 'layer2'])
  })

  it('leaves the layer of a dragged block alone when the bands are hidden', () => {
    banded()
    useUi.getState().setLayersShown(false)

    now().beginGesture()
    now().gestureMove([{ id: 'svc1', x: 700, y: 120 }])
    now().gestureDrop('svc1', { x: 700, y: 120 }, true)
    now().endGesture()

    expect(layersOfBlocks()).toEqual(['layer1', 'layer2'])
  })
})

describe('switching a pack on or off', () => {
  const startWith = (...packs: PackManifest[]) => useDiagram.setState(createInitialState(installed(...packs)), true)

  it('is an undo step: switching a pack on adds its questions, and undo takes them off again', async () => {
    startWith(privacy)
    now().addBlock('database', { x: 0, y: 0 })
    const before = now().model

    expect(await now().setPackActive('privacy', true)).toEqual({ ok: true })
    expect(now().model).toEqual({ ...before, packs: [{ id: 'core', version: '1.0.0' }, { id: 'privacy', version: '1.0.0' }] })
    expect(now().packs.map((pack) => pack.id)).toEqual(['core', 'privacy'])
    expect(now().findings.map((finding) => finding.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup', 'asks'])

    now().undo()
    expect(now().model).toBe(before)
    expect(now().packs.map((pack) => pack.id)).toEqual(['core'])
    expect(now().findings.map((finding) => finding.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup'])

    now().redo()
    expect(now().packs.map((pack) => pack.id)).toEqual(['core', 'privacy'])
  })

  it('switches a pack off without touching the diagram, and keeps core in the list when it was the only other one', async () => {
    startWith(privacy)
    await now().setPackActive('privacy', true)
    now().addBlock('database', { x: 0, y: 0 })
    const drawn = now().model

    expect(await now().setPackActive('privacy', false)).toEqual({ ok: true })
    expect(now().model).toEqual({ ...drawn, packs: [{ id: 'core', version: '1.0.0' }] })
    expect(now().packs.map((pack) => pack.id)).toEqual(['core'])
    expect(now().findings.map((finding) => finding.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup'])
  })

  it('changes nothing when the pack cannot be switched on', async () => {
    startWith(privacy, copy)
    await now().setPackActive('privacy', true)
    const before = now().history

    expect(await now().setPackActive('privacy-again', true)).toEqual({
      ok: false,
      error: 'Privacy again was not switched on: its rule "asks" has the same id as one in "Privacy".',
    })
    expect(await now().setPackActive('not-installed', true)).toEqual({
      ok: false,
      error: 'The pack "not-installed" is not installed in this copy of the app.',
    })
    expect(now().history).toBe(before)
    expect(now().model.packs).toEqual([
      { id: 'core', version: '1.0.0' },
      { id: 'privacy', version: '1.0.0' },
    ])
  })

  it('loads the bundled packs only for a diagram that lists one', async () => {
    let loads = 0
    useDiagram.setState(createInitialState(createRegistry([{ folder: 'privacy', load: () => (loads++, Promise.resolve(privacy)) }])), true)

    await now().open(model([node('db1', 'database')]))
    await now().replace(model([node('db2', 'database')]))
    expect(loads).toBe(0)

    await now().open(model([node('db1', 'database')], [], [], [{ id: 'privacy' }]))
    expect(loads).toBe(1)
    expect(now().packs.map((pack) => pack.id)).toEqual(['core', 'privacy'])
  })

  it('runs the packs a diagram is opened with, loading them first and leaving out the ones that cannot be used', async () => {
    startWith(privacy)
    await now().open(model([node('db1', 'database')], [], [], [{ id: 'privacy', version: '1.0.0' }, { id: 'gone', version: '1.0.0' }]))

    expect(now().packs.map((pack) => pack.id)).toEqual(['core', 'privacy'])
    expect(now().findings.map((finding) => finding.ruleId)).toEqual(['core-db-no-replica', 'core-db-no-backup', 'asks'])
  })
})

describe('blocks on top of each other', () => {
  it('are moved apart in one step, which can be undone', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 40, y: 0 })
    expect(overlapsOf(now().model)).toEqual([{ a: 'svc1', b: 'db1' }])
    const steps = now().history.past.length

    now().separate()

    expect(now().model.layout.db1).toEqual({ x: 40, y: 104, w: 200, h: 64 })
    expect(overlapsOf(now().model)).toEqual([])
    expect(now().history.past.length).toBe(steps + 1)

    now().undo()
    expect(now().model.layout.db1).toEqual({ x: 40, y: 0, w: 200, h: 64 })
  })

  it('are no step at all when none can move', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().updateBlock('svc1', { locked: true })
    const steps = now().history.past.length

    now().separate()

    expect(now().history.past.length).toBe(steps)
  })
})

describe('what the packs offer', () => {
  it('adds the layers a pack offers, after the ones the diagram has, as one step to undo', () => {
    now().addLayer()
    now().updateLayer('layer1', { name: 'Sources' })
    const steps = now().history.past.length

    now().addLayers([
      { id: 'ingestion', name: 'Ingestion', order: 0, orientation: 'column' },
      { id: 'serving', name: 'Serving', order: 1, orientation: 'column' },
    ])

    expect(now().model.layers?.map((layer) => [layer.id, layer.order])).toEqual([
      ['layer1', 0],
      ['ingestion', 1],
      ['serving', 2],
    ])
    expect(now().history.past.length).toBe(steps + 1)
    now().undo()
    expect(now().model.layers?.map((layer) => layer.id)).toEqual(['layer1'])
  })

  it('drops a piece in with its middle at a point, selects what it added and asks for it to be shown', () => {
    const starter = { ...starters[0]!, packId: 'gcp-data-lake' }
    const ui = useUi.getState()
    ui.setTab('review')

    dropIn(starter, { x: 500, y: 400 })

    // The piece is 400 by 620, so its top-left corner is 200 left and 310 up from the middle.
    expect(now().model.nodes.map((thing) => [thing.id, thing.name, thing.parent])).toEqual([
      ['grp1', 'Data lake', undefined],
      ['grp2', 'Raw zone', 'grp1'],
      ['grp3', 'Curated zone', 'grp1'],
      ['grp4', 'Consumption zone', 'grp1'],
    ])
    expect(now().model.layout.grp1).toEqual({ x: 300, y: 90, w: 400, h: 620 })
    expect(useUi.getState().selected).toEqual({ nodes: ['grp1'], edges: [] })
    expect(useUi.getState().tab).toBe('review')
    expect(useUi.getState().showRequest).toEqual(['grp1', 'grp2', 'grp3', 'grp4'])
    expect(useUi.getState().toasts.at(-1)).toMatchObject({ tone: 'success', message: 'Added "Data lake with three zones".' })
    expect(now().history.past).toHaveLength(1)
  })
})

describe('flows', () => {
  /* A service that calls a database, and a flow to walk it. */
  const walkable = () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')
    return now().addFlow('Nightly load')
  }
  const stepsNow = () => (now().model.flows ?? []).map((flow) => [flow.name, flow.steps.map((step) => step.id)])

  it('are added, named, copied and taken away, each as one undo step', () => {
    const id = walkable()
    const before = now().history.past.length

    expect(now().model.flows).toEqual([{ id: 'flow1', name: 'Nightly load', steps: [] }])
    now().renameFlow(id, 'Sign in')
    now().duplicateFlow(id)
    expect((now().model.flows ?? []).map((flow) => flow.name)).toEqual(['Sign in', 'Sign in (copy)'])
    expect(now().history.past).toHaveLength(before + 2)

    now().undo()
    expect((now().model.flows ?? []).map((flow) => flow.name)).toEqual(['Sign in'])
    now().redo()
    expect((now().model.flows ?? []).map((flow) => flow.name)).toEqual(['Sign in', 'Sign in (copy)'])

    now().removeFlow(id)
    expect((now().model.flows ?? []).map((flow) => flow.name)).toEqual(['Sign in (copy)'])
    // The last one takes the list away with it.
    now().removeFlow('flow2')
    expect('flows' in now().model).toBe(false)
  })

  it('make no undo step out of a change that leaves them as they were', () => {
    const id = walkable()
    const before = now().history.past.length

    now().renameFlow(id, 'Nightly load')
    now().renameFlow('nowhere', 'Sign in')
    now().moveStep(id, 'nowhere', 1)

    expect(now().addStep('nowhere', { type: 'note', caption: 'No flow' })).toBe('')
    expect(now().history.past).toHaveLength(before)
  })

  it('say which step was added, and change, move and take steps away', () => {
    const id = walkable()
    const first = now().addStep(id, { type: 'message', caption: 'The service calls the database.', edge: 'e1' })
    expect(first).toBe('s1')

    const second = now().addStep(id, { type: 'note', caption: 'A note.' })
    now().addStep(id, { type: 'note', caption: 'First, though.' }, 0)
    expect(stepsNow()).toEqual([['Nightly load', ['s3', 's1', 's2']]])

    now().updateStep(id, second, { caption: 'A better note.', actor: 'Nobody' })
    now().updateStep(id, second, { actor: undefined })
    expect(now().model.flows?.[0]?.steps[2]).toEqual({ id: 's2', type: 'note', caption: 'A better note.' })

    now().moveStep(id, first, 1)
    expect(stepsNow()).toEqual([['Nightly load', ['s3', 's2', 's1']]])
    now().removeStep(id, second)
    expect(stepsNow()).toEqual([['Nightly load', ['s3', 's1']]])

    // Each of those was one step to undo.
    now().undo()
    expect(stepsNow()).toEqual([['Nightly load', ['s3', 's2', 's1']]])
  })

  it('forget the blocks and connections that are removed, as part of the same undo step', () => {
    const id = walkable()
    now().addStep(id, { type: 'timeout', caption: 'The save times out.', edge: 'e1', failedNodes: ['db1'] })
    const before = now().history.past.length

    now().removeElements(['db1'], [])

    expect(now().model.flows?.[0]?.steps).toEqual([{ id: 's1', type: 'timeout', caption: 'The save times out.' }])
    expect(now().history.past).toHaveLength(before + 1)
    now().undo()
    expect(now().model.flows?.[0]?.steps).toEqual([{ id: 's1', type: 'timeout', caption: 'The save times out.', edge: 'e1', failedNodes: ['db1'] }])
  })
})

describe('joining two blocks that are already joined', () => {
  it('adds nothing, selects the connection there and says so', () => {
    now().addBlock('service', { x: 0, y: 0 })
    now().addBlock('database', { x: 320, y: 0 })
    now().addConnection('svc1', 'db1')
    const before = now().history.past.length

    now().addConnection('svc1', 'db1')

    expect(now().model.edges).toHaveLength(1)
    expect(now().history.past).toHaveLength(before)
    expect(useUi.getState().selected.edges).toEqual(['e1'])
    expect(useUi.getState().toasts.at(-1)?.message).toBe('These blocks are already joined, so nothing was added.')
  })
})

describe('the steps kept with the tab', () => {
  it('come back with a diagram that is opened with them, and can be taken back from there', async () => {
    const blank = now().model
    now().addBlock('service', { x: 0, y: 0 })
    const one = now().model

    await now().open(one, { past: [blank], future: [] })

    expect(now().history.past).toHaveLength(1)
    now().undo()
    expect(now().model).toEqual(blank)

    // With none given there is nothing to undo, as before.
    await now().open(one)
    expect(now().history.past).toEqual([])
  })
})

describe('a note in the store', () => {
  it('arrives with nothing in it and opens for writing at once', () => {
    const id = now().addBlock('note', { x: 0, y: 0 })

    expect(id).toBe('note1')
    expect(now().model.nodes[0]).toMatchObject({ id: 'note1', type: 'note', name: '' })
    expect(useUi.getState().renaming).toBe('note1')
    // Any other block is named after its type, and does not open for writing.
    now().addBlock('service', { x: 400, y: 0 })
    expect(now().model.nodes[1]?.name).toBe('Service 1')
  })

  it('is never joined, and nothing is said, since there is no such connection to make', () => {
    now().addBlock('note', { x: 0, y: 0 })
    now().addBlock('service', { x: 400, y: 0 })
    const before = now().history.past.length
    const said = useUi.getState().toasts.length

    now().addConnection('note1', 'svc1')
    now().addConnection('svc1', 'note1')

    expect(now().model.edges).toEqual([])
    expect(now().history.past).toHaveLength(before)
    expect(useUi.getState().toasts).toHaveLength(said)
  })

  it('is counted apart in what the diagram holds', () => {
    now().addBlock('note', { x: 0, y: 0 })
    now().addBlock('service', { x: 400, y: 0 })

    expect(counted(now().model.nodes)).toEqual({ blocks: 1, notes: 1 })
  })
})

describe('the level of the diagram', () => {
  it('is set as one change, and taken away as one', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database')], []))

    useDiagram.getState().setLevel('containers')
    expect(useDiagram.getState().model.level).toBe('containers')

    useDiagram.getState().setLevel(undefined)
    expect('level' in useDiagram.getState().model).toBe(false)
  })

  it('can be stepped back through the undo', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service')], []))

    useDiagram.getState().setLevel('components')
    useDiagram.getState().undo()

    expect('level' in useDiagram.getState().model).toBe(false)
  })
})
