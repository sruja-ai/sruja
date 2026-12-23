import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { beginReturn, focusReview, openFindingProperties, restoreReview } from './reviewFocus.ts'

describe('coming back to the review where it was left', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A page whose frames are kept until the test runs them, so what a frame asks is seen before the frame answers. */
  function frames() {
    const kept: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (kept.push(run), kept.length))
    const cancel = vi.fn()
    vi.stubGlobal('cancelAnimationFrame', cancel)
    return {
      kept,
      runs: (howMany = 1) => { for (let at = 0; at < howMany; at += 1) kept.shift()?.() },
      cancel,
    }
  }

  it('asks for the way back to be scheduled, and takes the word only once the card is landed on', () => {
    const page = frames()
    const land = vi.fn()
    const consume = vi.fn()

    const stop = beginReturn('the-card', { landsOnAside: false, openAside: vi.fn(), land, consume })
    expect(consume).not.toHaveBeenCalled()
    expect(land).not.toHaveBeenCalled()

    // The frame fires: the card is landed on, and only then is the word taken, so no redraw can call the way off.
    page.runs()
    expect(land).toHaveBeenCalledWith('the-card')
    expect(consume).toHaveBeenCalledOnce()
    expect(page.kept).toHaveLength(0)

    // Taking the frames back after they ran is safe, and asks for nothing further.
    stop()
    expect(page.kept).toHaveLength(0)

    // What the frames left behind is taken back when the card goes away before they ran.
    const other = frames()
    const stopped = beginReturn('gone', { landsOnAside: false, openAside: vi.fn(), land: vi.fn(), consume: vi.fn() })
    stopped()
    other.runs()
    expect(land).toHaveBeenCalledTimes(1)
    expect(other.cancel).toHaveBeenCalled()
  })

  it('opens the section of what was put aside first, and lands once it is drawn in the frame after', () => {
    const page = frames()
    const openAside = vi.fn()
    const land = vi.fn()
    const consume = vi.fn()

    beginReturn('aside-card', { landsOnAside: true, openAside, land, consume })
    page.runs()
    expect(openAside).toHaveBeenCalledOnce()
    expect(land).not.toHaveBeenCalled()

    // The card of the section is drawn in this frame's render; it is landed on now, and the word is taken.
    page.runs()
    expect(land).toHaveBeenCalledWith('aside-card')
    expect(consume).toHaveBeenCalledOnce()
  })

  // What is said of the question is drawn in the frame after it is asked for. The landing waits for that frame, so the
  // words are on the page, and heard, before the focus goes on to the card.
  it('waits a frame for what is said of the question, so it is heard before the focus goes on', () => {
    const page = frames()
    const land = vi.fn()
    const consume = vi.fn()

    beginReturn('next-card', { said: true, landsOnAside: false, openAside: vi.fn(), land, consume })
    page.runs()
    expect(land).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()

    page.runs()
    expect(land).toHaveBeenCalledWith('next-card')
    expect(consume).toHaveBeenCalledOnce()
  })

  it('leaves the way back alone where a word of it stands, and lets the review land instead', () => {
    useUi.setState({ reviewReturn: { key: 'somewhere', question: 'Why?', about: 'Service 1', askedOf: [], order: [] } })
    const page = frames()
    vi.stubGlobal('document', { querySelector: () => null, getElementById: () => null })

    focusReview()

    // Nothing is asked for, and the word stands for the review to land on: no pull to the first card races it.
    expect(page.kept).toHaveLength(0)
    expect(useUi.getState().reviewReturn).toMatchObject({ key: 'somewhere' })
    useUi.setState({ reviewReturn: null })
  })

  it('brings the card it left from into view and puts the focus in it', () => {
    const page = frames()
    const firstMain = { focus: vi.fn() }
    const leftMain = { focus: vi.fn() }
    const first = { dataset: { question: 'kept-first' }, scrollIntoView: vi.fn(), querySelector: () => firstMain }
    const left = { dataset: { question: 'kept-second' }, scrollIntoView: vi.fn(), querySelector: () => leftMain }
    vi.stubGlobal('document', { querySelectorAll: () => [first, left], querySelector: () => null, getElementById: () => null })

    restoreReview('kept-second')
    page.runs()

    expect(left.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(leftMain.focus).toHaveBeenCalledOnce()
    expect(first.scrollIntoView).not.toHaveBeenCalled()
    expect(firstMain.focus).not.toHaveBeenCalled()
  })

  it('falls to the first card, into view as well, where the one it left from is gone', () => {
    const page = frames()
    const only = { dataset: { question: 'another' }, scrollIntoView: vi.fn(), focus: vi.fn() }
    vi.stubGlobal('document', { querySelectorAll: () => [only], querySelector: () => only, getElementById: () => null })

    restoreReview('taken-away')
    page.runs()

    expect(only.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(only.focus).toHaveBeenCalledOnce()
  })

  it('puts the focus in the review itself where no card is there to take it', () => {
    const page = frames()
    const tab = { focus: vi.fn() }
    vi.stubGlobal('document', { querySelectorAll: () => [], querySelector: () => null, getElementById: () => tab })

    restoreReview('taken-away')
    page.runs()

    expect(tab.focus).toHaveBeenCalledOnce()
  })

  // Where a change cleared every question, nothing is landed on: the review goes to its top, where what is no longer asked
  // is said, and the focus goes into the Review tab. A card that is drawn for another reason is not landed on in its place.
  it('puts the focus in the Review tab, with the review at its top, where nothing is landed on', () => {
    const page = frames()
    const tab = { focus: vi.fn() }
    const panel = { scrollTop: 240 }
    const drawn = { focus: vi.fn() }
    vi.stubGlobal('document', { querySelectorAll: () => [drawn], querySelector: () => drawn, getElementById: (id: string) => (id === 'tab-review' ? tab : panel) })

    restoreReview(null)
    page.runs()

    expect(tab.focus).toHaveBeenCalledOnce()
    expect(panel.scrollTop).toBe(0)
    expect(drawn.focus).not.toHaveBeenCalled()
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
