import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { openFindingProperties, restoreReview } from './reviewFocus.ts'

describe('coming back to the review where it was left', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('brings the card it left from into view and puts the focus in it', () => {
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (frames.push(run), frames.length))
    const firstMain = { focus: vi.fn() }
    const leftMain = { focus: vi.fn() }
    const first = { dataset: { question: 'kept-first' }, scrollIntoView: vi.fn(), querySelector: () => firstMain }
    const left = { dataset: { question: 'kept-second' }, scrollIntoView: vi.fn(), querySelector: () => leftMain }
    const stray = { focus: vi.fn() }
    vi.stubGlobal('document', {
      querySelectorAll: () => [first, left],
      querySelector: () => stray,
    })

    restoreReview('kept-second')
    frames.shift()!()

    expect(left.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(leftMain.focus).toHaveBeenCalledOnce()
    expect(first.scrollIntoView).not.toHaveBeenCalled()
    expect(firstMain.focus).not.toHaveBeenCalled()
    // The fallback that stands for a page with no such card is not asked for.
    expect(stray.focus).not.toHaveBeenCalled()
  })

  it('puts the focus in the first card where the one it left from is gone', () => {
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (frames.push(run), frames.length))
    const stray = { focus: vi.fn() }
    vi.stubGlobal('document', { querySelectorAll: () => [], querySelector: () => stray })

    restoreReview('taken-away')
    frames.shift()!()

    expect(stray.focus).toHaveBeenCalledOnce()
  })
})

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
