import { beforeEach, describe, expect, it } from 'vitest'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/** The sources of the two places where another diagram takes the screen, read as text for the wiring they hold. */
const sources = import.meta.glob<string>(['./diagrams.ts', './examples.ts'], { eager: true, query: '?raw', import: 'default' })

const draft = (words = 'Half a thought.') => ({ words, who: 'Dilip', answering: true })

describe('the words of answers kept by the review', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ reviewDrafts: {}, reviewReturn: null })
  })

  it('gives all of them up at once, with the word of where the review left from', () => {
    useUi.setState({ reviewDrafts: { 'core:k1': draft(), 'core:k2': draft('Other words.'), 'core:k3': draft('') } })
    useUi.setState({ reviewReturn: 'a card' })

    useUi.getState().clearReviewDrafts()
    useUi.getState().setReviewReturn(null)

    expect(useUi.getState().reviewDrafts).toEqual({})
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
    for (const [name, source] of [['diagrams.ts', sources['./diagrams.ts'] ?? ''], ['examples.ts', sources['./examples.ts'] ?? '']] as const) {
      const after = source.split('setReviewOpen([])').slice(1).join('setReviewOpen([])')
      expect(after.slice(0, 200).includes('clearReviewDrafts()'), `${name} gives the kept words up`).toBe(true)
      expect(after.slice(0, 200).includes('setReviewReturn(null)'), `${name} gives the way back up`).toBe(true)
    }
  })
})
