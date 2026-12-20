import { describe, expect, it } from 'vitest'
import { copiedInTab, cutFromDiagram, forgetCut, markCut } from './copied.ts'

/*
 * What this tab copied, in the shape it is asked for while pasting: kept as text, marked when it
 * reached the system clipboard, and the mark a cut leaves behind. All plain state, so all asked
 * directly, from the state it starts in.
 */

describe('what was copied in this tab', () => {
  it('keeps what was copied, and says it has not reached the system yet', () => {
    copiedInTab.keep('Orders API')

    expect(copiedInTab.current()).toEqual({ text: 'Orders API', reachedSystem: false })
  })

  it('marks it reached only when the system clipboard holds the same text', () => {
    copiedInTab.forget()
    copiedInTab.reachedSystem('Payments API')

    copiedInTab.keep('Payments API')
    copiedInTab.reachedSystem('Orders API')

    expect(copiedInTab.current()).toEqual({ text: 'Payments API', reachedSystem: false })

    copiedInTab.reachedSystem('Payments API')
    expect(copiedInTab.current()).toEqual({ text: 'Payments API', reachedSystem: true })
  })

  it('forgets it all when the page is left, so nothing is pasted from a visit before', () => {
    copiedInTab.keep('Orders API')

    copiedInTab.forget()

    expect(copiedInTab.current()).toBeNull()
  })
})

describe('the diagram a cut was made in', () => {
  it('is said once and used up by the saying: a paste is a cut’s one way back', () => {
    markCut('orders')

    expect(cutFromDiagram()).toBe('orders')
    expect(cutFromDiagram()).toBeNull()
  })

  it('is forgotten when what was copied is not a cut', () => {
    markCut('orders')

    forgetCut()

    expect(cutFromDiagram()).toBeNull()
  })
})
