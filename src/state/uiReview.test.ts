import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/** The source of the place where another diagram takes the screen, read as text for the wiring it holds. */
const sources = import.meta.glob<string>('./diagrams.ts', { eager: true, query: '?raw', import: 'default' })

const draft = (words = 'Half a thought.') => ({ words, who: 'Dilip', answering: true })

describe('the words of answers kept by the review', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ reviewDrafts: {}, reviewReturn: null, reviewAccount: null })
  })

  it('gives all of them up at once, with the word of where the review left from and what it said of it', () => {
    useUi.setState({ reviewDrafts: { 'core:k1': draft(), 'core:k2': draft('Other words.'), 'core:k3': draft('') } })
    useUi.setState({
      reviewReturn: { key: 'a card', question: 'Why?', followed: { key: 'core-x:svc1', about: 'Service 1' }, order: [] },
      reviewAccount: { kind: 'changed', followed: 'core-x:svc1', landed: 'another', section: 'open' },
    })

    useUi.getState().clearReviewDrafts()
    useUi.getState().setReviewReturn(null)

    expect(useUi.getState().reviewDrafts).toEqual({})
    expect(useUi.getState().reviewAccount).toBeNull()
  })

  it('takes what was said of the question away when the review is left', () => {
    useUi.setState({ reviewAccount: { kind: 'changed', followed: 'core-x:svc1', landed: 'another', section: 'open' } })

    useUi.getState().setReviewAccount(null)

    expect(useUi.getState().reviewAccount).toBeNull()
  })

  it('prunes the words of questions that are no longer on the review, and keeps the rest', () => {
    useUi.setState({ reviewDrafts: { kept: draft(), gone: draft('Asked of a block since taken away.') } })

    useUi.getState().pruneReviewDrafts(new Set(['kept']))

    expect(useUi.getState().reviewDrafts).toEqual({ kept: draft() })
  })
})

describe('where another diagram takes the screen', () => {
  /** The wiring itself: the words and the word of where the review left belong to one diagram, so both go with it. */
  it('is where the review gives its kept words and its way back up', () => {
    const after = (sources['./diagrams.ts'] ?? '').split('setReviewOpen([])').slice(1).join('setReviewOpen([])')
    expect(after.slice(0, 200)).toContain('clearReviewDrafts()')
    expect(after.slice(0, 200)).toContain('setReviewReturn(null)')
  })
})
