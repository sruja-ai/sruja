import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The panel is drawn once, the way a server draws a page (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'
import { ReviewChanges } from './ReviewChanges.tsx'

describe('a change that is only a rule switch (PR review)', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    // The owner question is switched on, and answered by the diagram's default — so switching the
    // rule moves no question and changes no block: the delta is the rule switch alone.
    useDiagram.setState({
      model: {
        ...model([{ ...node('svc1', 'service'), parent: undefined }]),
        about: { owner: 'Data team' },
        enabledRules: ['core-no-owner'],
      },
    })
    useDiagram.getState().markChecked('Asha')
  })

  it('says the review stands changed, and offers the groups', () => {
    useDiagram.getState().setRuleEnabled('core-no-owner', false)

    const said = renderToStaticMarkup(<ReviewChanges />)

    expect(said).toContain('Changed since Asha')
    expect(said).toMatch(/<button [^>]*aria-expanded="false">Show changes<\/button>/)
    expect(said).toContain('Copy PR summary')
    expect(said).toContain('Download Markdown')
  })
})
