import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { openFindingProperties } from './reviewFocus.ts'

describe('opening the properties of a finding', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useUi.setState({ tab: 'review', reviewField: undefined, toasts: [] })
  })

  it('waits for the properties tab to be drawn before it puts the focus in its field', () => {
    // The frames are kept, not run at once, so the page can be drawn late, as it is in the browser.
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (frames.push(run), frames.length))
    const field = { focus: vi.fn(), querySelector: () => field, scrollIntoView: vi.fn() }
    const panel = { getAttribute: () => 'tab-review', querySelector: () => null }
    vi.stubGlobal('document', { getElementById: () => panel })

    useUi.setState({ tab: 'review', reviewField: undefined, toasts: [] })
    openFindingProperties({ ruleId: 'core-timeout-budget', packId: 'core', severity: 'warn', question: 'What happens if this call takes longer than its caller waits?', why: 'With its retries, this call can take longer than its caller waits for an answer.', targetId: 'e1' }, true)
    expect(useUi.getState().reviewField).toBe('timeoutMs')

    // The first frame sees the review still drawn, where the properties were not asked for yet.
    frames.shift()!()
    expect(field.focus).not.toHaveBeenCalled()

    // The properties are drawn on a later frame, and then the focus goes into the field.
    ;(panel as { getAttribute: () => string }).getAttribute = () => 'tab-properties'
    ;(panel as { querySelector: () => unknown }).querySelector = () => field
    frames.shift()!()
    expect(field.focus).toHaveBeenCalledOnce()
  })
})
