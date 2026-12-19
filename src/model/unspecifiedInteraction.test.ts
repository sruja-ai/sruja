import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { askedBy } from '../testing/fixtures.ts'
import { callOf, describeConnection, interactionOf, wordsOf } from './connections.ts'
import { systemFromOutline } from './fromOutline.ts'
import { updateConnection } from './ops.ts'
import { parseModel } from './validate.ts'

describe('an explicitly unspecified interaction', () => {
  it('overrides waiting without affecting a sibling queue suggestion', () => {
    const outline = 'Client app\n  Orders API\n    Real-time stream\n    Billing API'
    const built = systemFromOutline(outline, [core], [], { 3: 'unspecified' })
    if (!built.ok) throw new Error(built.trouble)
    expect(built.model.edges.map(interactionOf)).toEqual(['call', 'sends', 'unspecified'])
    expect(built.model.edges.map(callOf)).toEqual(['sync', 'async', 'unspecified'])
    expect(askedBy('core-no-timeout', built.model)).toEqual([])
    const billing = built.model.edges[2]!
    expect(billing.props).not.toHaveProperty('call')
    expect(wordsOf(billing)).toBe('unspecified')
    expect(describeConnection(billing, 'Orders', 'Billing')).toBe('Orders connects to Billing (interaction unspecified)')
  })

  it('removes evidence for the derived call when the interaction becomes unspecified', () => {
    const built = systemFromOutline('Orders API\n  Billing API', [core])
    if (!built.ok) throw new Error(built.trouble)
    const edge = built.model.edges[0]!
    edge.evidence = { call: { origin: 'inferred', confirmedBy: 'Lee' }, retries: { origin: 'human' } }
    const changed = updateConnection(built.model, edge.id, { interaction: 'unspecified' })
    expect(changed.edges[0]?.evidence).toEqual({ retries: { origin: 'human' } })
  })

  it('survives undo, redo and native JSON reload without a synchronous timeout question', async () => {
    const built = systemFromOutline('Orders API\n  Billing API', [core])
    if (!built.ok) throw new Error(built.trouble)
    useDiagram.setState(createInitialState(), true)
    const state = useDiagram.getState
    await state().open(built.model)
    const id = built.model.edges[0]!.id
    const timeouts = () => state().findings.filter((finding) => finding.ruleId === 'core-no-timeout')
    expect(timeouts()).toHaveLength(1)
    state().updateConnection(id, { interaction: 'unspecified' })
    expect(timeouts()).toEqual([])
    state().undo()
    expect(timeouts()).toHaveLength(1)
    state().redo()
    const parsed = await parseModel(JSON.parse(JSON.stringify(state().model)), [core])
    if (!parsed.ok) throw new Error(parsed.errors.join('; '))
    await state().open(parsed.model)
    expect(timeouts()).toEqual([])
    expect(state().model.edges[0]?.props).not.toHaveProperty('call')
    expect(state().model.edges[0]?.props.interaction).toBe('unspecified')
    state().updateConnection(id, { interaction: 'sends' })
    expect(state().model.edges[0]?.props.call).toBe('async')
    state().updateConnection(id, { interaction: 'call' })
    expect(state().model.edges[0]?.props.call).toBe('sync')
    expect(timeouts()).toHaveLength(1)
  })
})
