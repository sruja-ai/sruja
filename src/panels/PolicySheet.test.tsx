import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { PolicySheet } from './PolicySheet.tsx'

/**
 * The sheet that checks a drawing against a policy (spec 04): the standard policies to choose
 * from, a policy imported from a file or an address, and what each covers — coverage, said as
 * advice, never as a grade.
 */

describe('the sheet that checks a drawing against a policy', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({
      model: model([node('svc1', 'service', { instances: 1 }), node('db1', 'database', { replicas: 1 })], [edge('svc1', 'db1', { interaction: 'read-write' })]),
    })
    useUi.setState({ toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ checking: false })

    expect(renderToStaticMarkup(<PolicySheet />)).toBe('')
  })

  it('lists the standard policies, with who stands behind each and how many checks it holds', () => {
    useUi.setState({ checking: true })

    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('DPDP basics')
    expect(said).toContain('Reliability basics')
    expect(said).toContain('sruja')
    expect(said).toContain('5 checks')
    expect(said).toContain('6 checks')
  })

  it('offers a policy to import from a file, and one to fetch from an address', () => {
    useUi.setState({ checking: true })

    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('Import a policy file')
    expect(said).toContain('policy-url')
  })

  it('says a policy is advice, and that an imported one is nobody\u2019s word but its own', () => {
    useUi.setState({ checking: true })

    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('not legal advice')
    expect(said).toContain('not checked by anyone here')
  })

  it('says what the drawing does not reach of a policy it is checked against', async () => {
    useUi.setState({ checking: true, checkedPolicies: ['reliability-basics'] })
    await useDiagram.getState().open(useDiagram.getState().model)

    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('addresses')
    expect(said).toContain('What happens when this one instance is down?')
    expect(said).toContain('If this store is lost or corrupted, what is restored from?')
  })

  it('offers to put a check to one side, with a reason', async () => {
    useUi.setState({ checking: true, checkedPolicies: ['reliability-basics'] })
    await useDiagram.getState().open(useDiagram.getState().model)

    const said = renderToStaticMarkup(<PolicySheet />)

    expect(said).toContain('Not for this drawing')
  })
})
