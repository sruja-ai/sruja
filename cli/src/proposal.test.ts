import { describe, expect, it } from 'vitest'
import { bindingFor, withBindings } from '../../src/testing/decisionBindingsFixture.ts'
import { edge, model, node } from '../../src/testing/fixtures.ts'
import { applyPatch, changedBetween, isPatch, OperationError, PATCH_VERSION } from './proposal.ts'

const base = model(
  [node('caller', 'service', { instances: 2 }), node('svc', 'service', { instances: 2 }), node('db', 'database', { replicas: 2 })],
  [edge('caller', 'svc', { timeoutMs: 1000 }), edge('svc', 'db', { timeoutMs: 1000, retries: 3 })],
)

const patch = (operations: unknown[]) => ({ patchVersion: PATCH_VERSION, operations })

describe('a proposal patch', () => {
  it('is told apart from a whole diagram by its own version', () => {
    expect(isPatch(patch([]))).toBe(true)
    expect(isPatch({ nodes: [] })).toBe(false)
  })

  it('adds, updates and removes against a copy, leaving the file it read as it was', () => {
    const after = applyPatch(
      base,
      patch([
        { op: 'add', target: 'block', value: { id: 'cache', type: 'cache', name: 'Cache', props: { instances: 2 } } },
        { op: 'update', target: 'connection', id: 'svc->db', changes: { props: { retries: 1 } }, removeProps: ['timeoutMs'] },
        { op: 'remove', target: 'connection', id: 'caller->svc' },
      ]),
    )

    expect(after.nodes.map((one) => one.id)).toContain('cache')
    expect(after.edges.map((one) => one.id)).toEqual(['svc->db'])
    expect(after.edges[0]?.props).toEqual({ retries: 1 })
    // The base is a source, not a workspace: nothing above touched it.
    expect(base.nodes.map((one) => one.id)).not.toContain('cache')
    expect(base.edges.map((one) => one.id)).toEqual(['caller->svc', 'svc->db'])
    expect(base.edges[1]?.props).toEqual({ timeoutMs: 1000, retries: 3 })
  })

  it('reports what changed, by entity and property', () => {
    const after = applyPatch(
      base,
      patch([
        { op: 'add', target: 'block', value: { id: 'cache', type: 'cache', name: 'Cache' } },
        { op: 'update', target: 'connection', id: 'svc->db', changes: { props: { retries: 1 } }, removeProps: ['timeoutMs'] },
        { op: 'remove', target: 'connection', id: 'caller->svc' },
      ]),
    )

    expect(changedBetween(base, after)).toEqual({
      blocksAdded: ['cache'],
      blocksRemoved: [],
      blocksChanged: [],
      connectionsAdded: [],
      connectionsRemoved: ['caller->svc'],
      connectionsChanged: [{ id: 'svc->db', fields: ['props.timeoutMs', 'props.retries'] }],
    })
  })

  it('refuses a version it does not read', () => {
    expect(() => applyPatch(base, { patchVersion: 2, operations: [] })).toThrow(/not supported/)
    expect(() => applyPatch(base, { operations: [] })).toThrow(/not supported/)
  })

  it('refuses a patch that is not shaped like one', () => {
    expect(() => applyPatch(base, null)).toThrow(/must be an object/)
    expect(() => applyPatch(base, { patchVersion: 1 })).toThrow(/operations array/)
    expect(() => applyPatch(base, patch(['not an operation']))).toThrow(/must be an object/)
    expect(() => applyPatch(base, patch([{ op: 'move', target: 'block', id: 'svc' }]))).toThrow(/"op" must be/)
    expect(() => applyPatch(base, patch([{ op: 'remove', target: 'diagram', id: 'svc' }]))).toThrow(/"target" must be/)
  })

  it('refuses an operation that names nothing, and takes none of the others with it', () => {
    expect(() => applyPatch(base, patch([{ op: 'remove', target: 'block', id: 'nope' }]))).toThrow(/no block "nope"/)
    expect(() => applyPatch(base, patch([{ op: 'update', target: 'connection', id: 'nope', changes: { label: 'x' } }]))).toThrow(/no connection "nope"/)
    // The first operation would hold; the second does not, so the patch is refused whole.
    expect(() => applyPatch(base, patch([{ op: 'add', target: 'block', value: { id: 'cache', type: 'cache', name: 'Cache' } }, { op: 'remove', target: 'block', id: 'nope' }]))).toThrow(
      /no block "nope"/,
    )
  })

  it('refuses a second block with an id already used', () => {
    expect(() => applyPatch(base, patch([{ op: 'add', target: 'block', value: { id: 'svc', type: 'service', name: 'Again' } }]))).toThrow(/already used/)
  })

  it('a drawing saved before it kept a dismissed list still takes an added block', () => {
    const legacy = { version: 1, nodes: [node('svc-payments', 'service')], edges: [] }
    const after = applyPatch(legacy as unknown as typeof base, patch([{ op: 'add', target: 'block', value: { id: 'db-payments', type: 'database', name: 'Payments DB' } }]))
    expect(after.nodes.map((one) => one.id)).toEqual(['svc-payments', 'db-payments'])
  })

  it('a block cannot take the id a record kept beside a binding names', () => {
    // A value that was one record is kept inside { kept } when a binding is added beside it: what it names is still reserved.
    const bound = withBindings(model([node('svc-payments', 'service')], []), [{ kept: bindingFor({ decisionId: 'd2', serviceId: 'svc3', databaseId: 'db2' }) }, bindingFor({ serviceId: 'svc-payments' })])
    expect(() => applyPatch(bound, patch([{ op: 'add', target: 'block', value: { id: 'db2', type: 'database', name: 'Payments DB' } }]))).toThrow(/"db2" is already used or still referred to/)
  })

  it('an added block cannot take the id a decision binding still names', () => {
    // The database is gone from the drawing, but a binding still names its id: a new block under it would silently become what the check guards.
    const bound = withBindings(model([node('svc-payments', 'service')], []), [bindingFor({ serviceId: 'svc-payments', databaseId: 'db-gone' })])
    const attempt = () => applyPatch(bound, patch([{ op: 'add', target: 'block', value: { id: 'db-gone', type: 'database', name: 'Payments DB' } }]))
    expect(attempt).toThrow(/"db-gone" is already used or still referred to/)
    expect(() => attempt()).toThrow(OperationError)
    try {
      attempt()
    } catch (error) {
      expect((error as OperationError).reason).toBe('duplicate_id')
    }
  })

  it('refuses an add without what a block or connection needs', () => {
    expect(() => applyPatch(base, patch([{ op: 'add', target: 'block', value: { type: 'service', name: 'No id' } }]))).toThrow(/value.id/)
    expect(() => applyPatch(base, patch([{ op: 'add', target: 'block', value: { id: 'x', name: 'No type' } }]))).toThrow(/value.type/)
    expect(() => applyPatch(base, patch([{ op: 'add', target: 'connection', value: { id: 'x', from: 'svc' } }]))).toThrow(/from.*to/)
  })

  it('refuses an update of a field an entity does not have, or of its id', () => {
    expect(() => applyPatch(base, patch([{ op: 'update', target: 'block', id: 'svc', changes: { colour: 'red' } }]))).toThrow(/not a field of a block/)
    expect(() => applyPatch(base, patch([{ op: 'update', target: 'block', id: 'svc', changes: { id: 'other' } }]))).toThrow(/cannot be changed/)
    expect(() => applyPatch(base, patch([{ op: 'update', target: 'block', id: 'svc' }]))).toThrow(/needs "changes" or "removeProps"/)
  })

  it('refuses to remove a property that is not there', () => {
    expect(() => applyPatch(base, patch([{ op: 'update', target: 'block', id: 'svc', removeProps: ['nope'] }]))).toThrow(/has no property "nope"/)
  })

  it('refuses a patch whose result has a connection or a parent that goes nowhere', () => {
    expect(() => applyPatch(base, patch([{ op: 'remove', target: 'block', id: 'db' }]))).toThrow(/ends at "db"/)
    expect(() => applyPatch(base, patch([{ op: 'remove', target: 'block', id: 'svc' }]))).toThrow(/starts at "svc"|ends at "svc"/)
    expect(() => applyPatch(base, patch([{ op: 'update', target: 'block', id: 'svc', changes: { parent: 'ghost' } }]))).toThrow(/inside "ghost"/)
    expect(() => applyPatch(base, patch([{ op: 'add', target: 'connection', value: { id: 'x', from: 'svc', to: 'ghost' } }]))).toThrow(/ends at "ghost"/)
  })
})
