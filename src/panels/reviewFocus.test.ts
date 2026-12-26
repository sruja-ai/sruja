import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { beginReturn, firstBlockerIn, firstReasonSentence, focusBlockerCard, focusReview, openDiagramProperties, openFindingProperties, restoreReview } from './reviewFocus.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'

/** A card in the open questions, as the review lands on one. */
const openCard = (key: string) => ({ key, section: 'open' as const })

describe('the way back to the review, where it was left', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A page whose frames are kept until the test runs them, and dropped when taken back, as a browser drops them. */
  function frames() {
    let next = 1
    const kept = new Map<number, () => void>()
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (kept.set(next, run), next++))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => kept.delete(id))
    const run = () => {
      const entry = kept.entries().next()
      if (entry.done) return
      kept.delete(entry.value[0])
      entry.value[1]()
    }
    return { kept, run, runAll: () => { while (kept.size > 0) run() } }
  }

  /** A card on the page, by its key, that can take the focus; which took it is kept. */
  function pageOf(keys: readonly string[]) {
    const focused: string[] = []
    const cards = keys.map((key) => ({ dataset: { question: key }, closest: () => null, scrollIntoView: vi.fn(), querySelector: () => ({ focus: () => void focused.push(key) }) }))
    const tab = { focus: () => void focused.push('tab-review') }
    const panel = { scrollTop: 120 }
    vi.stubGlobal('document', { querySelectorAll: () => cards, querySelector: () => null, getElementById: (id: string) => (id === 'tab-review' ? tab : panel) })
    return { focused, panel }
  }

  it('lands in the first frame, and takes the word in the same step, with no frame left queued', () => {
    const page = frames()
    const land = vi.fn()
    const consume = vi.fn()

    beginReturn(openCard('the-card'), { land, consume })
    expect(land).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()

    page.run()
    expect(land).toHaveBeenCalledOnce()
    expect(consume).toHaveBeenCalledOnce()
    expect(page.kept.size).toBe(0)
  })

  // What is said of the question is drawn in the frame after it is asked for. The landing waits for that frame, so the
  // words are on the page, and heard, before the focus goes on to the card.
  it('waits a frame for what is said of the question, then lands and takes the word in one step', () => {
    const page = frames()
    const land = vi.fn()
    const consume = vi.fn()

    beginReturn(openCard('next-card'), { said: true, land, consume })
    expect(page.kept.size).toBe(1)
    page.run()
    expect(land).not.toHaveBeenCalled()
    expect(page.kept.size).toBe(1)

    page.run()
    expect(land).toHaveBeenCalledWith(openCard('next-card'))
    expect(consume).toHaveBeenCalledOnce()
    expect(page.kept.size).toBe(0)
  })

  // The review was stopped here (round 1): the landing queued a frame of its own, which the word being taken could not
  // take back, so a review left in the meantime was still focused, on a tab that was no longer shown.
  it('lands nowhere where the review is left before the frame it would land in', () => {
    const page = frames()
    const land = vi.fn()
    const consume = vi.fn()

    const stop = beginReturn(openCard('next-card'), { said: true, land, consume })
    page.run()
    expect(page.kept.size).toBe(1)
    stop()
    expect(page.kept.size).toBe(0)

    page.runAll()
    expect(land).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()
  })

  // A card among the put aside stands in a section that is shut: the first frame opens it, and the landing follows in
  // the next, once it is drawn.
  it('opens what the landing needs in the first frame, and lands in the next', () => {
    const page = frames()
    const prepare = vi.fn()
    const land = vi.fn()
    const consume = vi.fn()

    beginReturn(openCard('aside-card'), { prepare, land, consume })
    page.run()
    expect(prepare).toHaveBeenCalledOnce()
    expect(land).not.toHaveBeenCalled()

    page.run()
    expect(land).toHaveBeenCalledWith(openCard('aside-card'))
    expect(consume).toHaveBeenCalledOnce()
    expect(page.kept.size).toBe(0)
  })

  it('lands nowhere where the review is left before the first frame', () => {
    const page = frames()
    const land = vi.fn()
    const consume = vi.fn()

    beginReturn(openCard('the-card'), { land, consume })()
    page.runAll()

    expect(land).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()
  })

  // With the landing itself, as the review uses it: two frames in, the word is taken and the focus has gone into the card.
  // A review left after that, with no card drawn, as one switched away is, is not focused on its tab by a frame left over.
  it('with the landing itself, asks the page for nothing after the frame it lands in', () => {
    const page = frames()
    const { focused } = pageOf(['next-card'])
    const consume = vi.fn()

    const stop = beginReturn(openCard('next-card'), { said: true, land: restoreReview, consume })
    page.run()
    page.run()
    expect(focused).toEqual(['next-card'])
    expect(consume).toHaveBeenCalledOnce()
    expect(page.kept.size).toBe(0)

    // The review is switched away before another frame: nothing is left to land.
    vi.stubGlobal('document', { querySelectorAll: () => [], querySelector: () => null, getElementById: () => ({ focus: () => void focused.push('tab-review') }) })
    stop()
    page.runAll()
    expect(focused).toEqual(['next-card'])
  })

  it('leaves the way back alone where a word of it stands, and lets the review land instead', () => {
    useUi.setState({ reviewReturn: { key: 'somewhere', question: 'Why?', followed: { key: 'core-x:e1', about: 'Service 1' }, order: [] } })
    const page = frames()
    vi.stubGlobal('document', { querySelector: () => null, getElementById: () => null })

    focusReview()

    // Nothing is asked for, and the word stands for the review to land on: no pull to the first card races it.
    expect(page.kept.size).toBe(0)
    expect(useUi.getState().reviewReturn).toMatchObject({ key: 'somewhere' })
    useUi.setState({ reviewReturn: null })
  })

  // The landing itself asks the page for nothing later: it is one step, so that a frame which runs it can be taken back.
  it('brings the card it left from into view and puts the focus in it, at once', () => {
    const page = frames()
    const firstMain = { focus: vi.fn() }
    const leftMain = { focus: vi.fn() }
    const first = { dataset: { question: 'kept-first' }, closest: () => null, scrollIntoView: vi.fn(), querySelector: () => firstMain }
    const left = { dataset: { question: 'kept-second' }, closest: () => null, scrollIntoView: vi.fn(), querySelector: () => leftMain }
    vi.stubGlobal('document', { querySelectorAll: () => [first, left], querySelector: () => null, getElementById: () => null })

    restoreReview(openCard('kept-second'))

    expect(page.kept.size).toBe(0)
    expect(left.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(leftMain.focus).toHaveBeenCalledOnce()
    expect(first.scrollIntoView).not.toHaveBeenCalled()
    expect(firstMain.focus).not.toHaveBeenCalled()
  })

  // One row of a card about several things put aside, and the card of the same words still open: the landing is told
  // apart by its section, and goes to the one that asks the question.
  it('lands on the card of that key in that section, where one of the same words stands in another', () => {
    frames()
    const focused: string[] = []
    const inSection = (section: string) => ({ dataset: { question: 'shared' }, closest: () => ({ dataset: { section } }), scrollIntoView: vi.fn(), querySelector: () => ({ focus: () => void focused.push(section) }) })
    vi.stubGlobal('document', { querySelectorAll: () => [inSection('open'), inSection('answered')], querySelector: () => null, getElementById: () => null })

    restoreReview({ key: 'shared', section: 'answered' })

    expect(focused).toEqual(['answered'])
  })

  it('falls to the first card, into view as well, where the one it left from is gone', () => {
    frames()
    const only = { dataset: { question: 'another' }, closest: () => null, scrollIntoView: vi.fn(), focus: vi.fn() }
    vi.stubGlobal('document', { querySelectorAll: () => [only], querySelector: () => only, getElementById: () => null })

    restoreReview({ key: 'taken-away', section: 'open' })

    expect(only.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect(only.focus).toHaveBeenCalledOnce()
  })

  it('puts the focus in the review itself where no card is there to take it', () => {
    frames()
    const tab = { focus: vi.fn() }
    vi.stubGlobal('document', { querySelectorAll: () => [], querySelector: () => null, getElementById: () => tab })

    restoreReview({ key: 'taken-away', section: 'open' })

    expect(tab.focus).toHaveBeenCalledOnce()
  })

  // Where a change cleared every question, nothing is landed on: the review goes to its top, where what is no longer asked
  // is said, and the focus goes into the Review tab. A card that is drawn for another reason is not landed on in its place.
  it('puts the focus in the Review tab, with the review at its top, where nothing is landed on', () => {
    frames()
    const { focused, panel } = pageOf(['drawn'])

    restoreReview(null)

    expect(focused).toEqual(['tab-review'])
    expect(panel.scrollTop).toBe(0)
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
    openFindingProperties({ ruleId: 'core-timeout-budget', packId: 'core', severity: 'warn', question: 'What happens if this call takes longer than its caller waits?', why: 'With its retries, this call can take longer than its caller waits for an answer.', targetId: 'e1' })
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

  // On a slow page a person can be in a field before the last frame comes. Taking the focus then sends their next key elsewhere.
  it.each([
    ['leaves the focus where the person has put it since', 'typing', 0],
    ['takes the focus from the button that was pressed', 'opener', 1],
    ['takes the focus when the pressed button is gone and nothing has it', 'body', 1],
  ] as const)('%s', (_, holder, times) => {
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (frames.push(run), frames.length))
    const field = { focus: vi.fn(), querySelector: () => field, scrollIntoView: vi.fn() }
    const holders = { opener: {}, typing: {}, body: {} }
    const page = { body: holders.body, activeElement: holders.opener, getElementById: () => ({ getAttribute: () => 'tab-properties', querySelector: () => field }) }
    vi.stubGlobal('document', page)

    openFindingProperties({ ruleId: 'core-timeout-budget', packId: 'core', severity: 'warn', question: 'How long?', why: 'It waits.', targetId: 'e1' })
    page.activeElement = holders[holder]
    frames.shift()!()

    expect(field.focus).toHaveBeenCalledTimes(times)
    expect(field.scrollIntoView).toHaveBeenCalledOnce()
  })

  // The card that was pressed goes away with the review, so without this the focus is left nowhere.
  it('puts the focus in the Properties tab, with the panel at its top, where the question names no field', () => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1))
    const tab = { focus: vi.fn() }
    const panel = { scrollTop: 400, getAttribute: () => 'tab-properties', querySelector: () => null }
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'tab-properties' ? tab : panel) })

    openFindingProperties({ ruleId: 'core-call-loop', packId: 'core', severity: 'warn', question: 'What stops this going round?', why: 'It calls itself.', targetId: 'e1' })

    expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewField: undefined })
    expect(tab.focus).toHaveBeenCalledOnce()
    expect(panel.scrollTop).toBe(0)
  })
})

describe('opening the properties of the diagram for its packs', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useUi.setState({ tab: 'review', selected: { nodes: [], edges: [] } })
  })

  it('clears the selection and, once the properties are drawn, focuses their tab with the panel at its top', () => {
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (frames.push(run), frames.length))
    let drawn = 'tab-review'
    const tab = { focus: vi.fn() }
    const panel = { scrollTop: 400, getAttribute: () => drawn }
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'tab-properties' ? tab : panel) })
    useUi.setState({ tab: 'review', selected: { nodes: ['orders'], edges: [] } })

    openDiagramProperties()
    expect(useUi.getState()).toMatchObject({ tab: 'properties', selected: { nodes: [], edges: [] } })
    frames.shift()!()
    expect(tab.focus).not.toHaveBeenCalled()

    drawn = 'tab-properties'
    frames.shift()!()
    expect(tab.focus).toHaveBeenCalledOnce()
    expect(panel.scrollTop).toBe(0)
  })
})

describe('jumping to the first CI blocker', () => {
  afterEach(() => vi.unstubAllGlobals())

  const makeQuestion = (ruleId: string, targetId: string, over: Partial<Question> = {}): Question => ({
    ruleId,
    packId: 'core',
    severity: 'warn',
    question: `Question for ${ruleId}?`,
    why: `Reason for ${ruleId}. More details.`,
    ...over,
    findings: [{ ruleId, packId: 'core', severity: over.severity ?? 'warn', question: `Question for ${ruleId}?`, why: `Reason for ${ruleId}. More details.`, targetId, ...(over.kind ? { kind: over.kind } : {}), ...(over.outcome ? { outcome: over.outcome } : {}) }],
  })

  it('picks the first violated invariant across open, answered, and put-aside sections', () => {
    const highAdvisory = makeQuestion('high-adv', 'a', { severity: 'high', kind: 'advisory' })
    const unverified = makeQuestion('unver', 'b', { kind: 'invariant', outcome: 'unverified' })
    const asideBlocker = makeQuestion('gate-aside', 'c', { kind: 'invariant', outcome: 'violated' })
    const openBlocker = makeQuestion('gate-open', 'd', { kind: 'invariant', outcome: 'violated' })

    const where = { open: [openBlocker, highAdvisory, unverified], answered: [], aside: [asideBlocker] }
    const first = firstBlockerIn(where, new Set(), false)!
    const second = firstBlockerIn(where, new Set(), false, first)!
    expect(second.question).toBe(asideBlocker)
    expect(firstBlockerIn(where, new Set(), false, second)).toEqual(first)
    expect(firstBlockerIn({ open: [highAdvisory, unverified, openBlocker], answered: [], aside: [asideBlocker] }, new Set(), false)).toMatchObject({
      key: presentationKey(openBlocker),
      section: 'open',
      inDeployment: false,
    })
    expect(firstBlockerIn({ open: [highAdvisory, unverified], answered: [], aside: [asideBlocker] }, new Set(), false)).toMatchObject({
      key: presentationKey(asideBlocker),
      section: 'aside',
      inDeployment: false,
    })
    expect(firstBlockerIn({ open: [highAdvisory, unverified], answered: [], aside: [] }, new Set(), false)).toBeNull()
  })

  it('marks deployment blockers only in conceptual view', () => {
    const depBlocker = makeQuestion('dep-gate', 'd', { kind: 'invariant', outcome: 'violated' })
    const keys = new Set([presentationKey(depBlocker)])

    expect(firstBlockerIn({ open: [depBlocker], answered: [], aside: [] }, keys, true)?.inDeployment).toBe(true)
    expect(firstBlockerIn({ open: [depBlocker], answered: [], aside: [] }, keys, false)?.inDeployment).toBe(false)
  })

  it('cycles only unverified invariant cards across open, answered, and put-aside sections, skipping advisories and violated', () => {
    const advisory = makeQuestion('adv', 'a', { kind: 'advisory' })
    const violated = makeQuestion('viol', 'b', { kind: 'invariant', outcome: 'violated' })
    const openUnverified = makeQuestion('unv-open', 'c', { kind: 'invariant', outcome: 'unverified' })
    const answeredUnverified = makeQuestion('unv-answered', 'd', { kind: 'invariant', outcome: 'unverified' })
    const asideUnverified = makeQuestion('unv-aside', 'e', { kind: 'invariant', outcome: 'unverified' })
    const where = { open: [advisory, violated, openUnverified], answered: [answeredUnverified], aside: [asideUnverified] }

    const first = firstBlockerIn(where, new Set(), false, undefined, 'unverified')!
    expect(first.question).toBe(openUnverified)
    const second = firstBlockerIn(where, new Set(), false, first, 'unverified')!
    expect(second.question).toBe(answeredUnverified)
    const third = firstBlockerIn(where, new Set(), false, second, 'unverified')!
    expect(third.question).toBe(asideUnverified)
    expect(firstBlockerIn(where, new Set(), false, third, 'unverified')).toEqual(first)
    expect(firstBlockerIn({ open: [], answered: [], aside: [] }, new Set(), false, undefined, 'unverified')).toBeNull()
  })

  it('marks unverified deployment blockers only in conceptual view', () => {
    const depUnverified = makeQuestion('dep-unv', 'a', { kind: 'invariant', outcome: 'unverified' })
    const keys = new Set([presentationKey(depUnverified)])

    expect(firstBlockerIn({ open: [depUnverified], answered: [], aside: [] }, keys, true, undefined, 'unverified')?.inDeployment).toBe(true)
    expect(firstBlockerIn({ open: [depUnverified], answered: [], aside: [] }, keys, false, undefined, 'unverified')?.inDeployment).toBe(false)
  })

  it('extracts the first sentence of a reason', () => {
    expect(firstReasonSentence('One call retries 9 times. That overwhelms the service.')).toBe('One call retries 9 times.')
    expect(firstReasonSentence('Single sentence without period')).toBe('Single sentence without period')
  })

  it('scrolls and focuses the blocker card in the matching section', () => {
    const focused: string[] = []
    const scrolled: { section: string; options: unknown }[] = []
    const card = (key: string, section: string) => ({
      dataset: { question: key },
      closest: () => ({ dataset: { section } }),
      scrollIntoView: (options: unknown) => void scrolled.push({ section, options }),
      querySelector: (sel: string) => (sel === '.finding__main' ? { focus: () => void focused.push(section) } : null),
    })
    vi.stubGlobal('document', { querySelectorAll: () => [card('shared', 'open'), card('shared', 'aside')] })

    focusBlockerCard('shared', 'aside')
    expect(scrolled).toEqual([{ section: 'aside', options: { block: 'start' } }])
    expect(focused).toEqual(['aside'])
  })
})
