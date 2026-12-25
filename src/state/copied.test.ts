import { describe, expect, it } from 'vitest'
import { clipboardText } from '../io/systemClipboard.ts'
import type { Clipboard } from '../model/clipboard.ts'
import { node } from '../testing/fixtures.ts'
import { emptyModel } from '../model/defaults.ts'
import { decision } from '../testing/policyRecords.ts'
import { useDiagram } from './store.ts'
import { copiedInTab, forgetCut, markCut, takeReturningCut } from './copied.ts'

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

describe('a cut on its way back', () => {
  const copyOfBlock = (name: string): Clipboard => ({ nodes: [{ ...node('db1', 'database'), name }], edges: [], layout: { db1: { x: 0, y: 0, w: 200, h: 80 } } })
  const orders = copyOfBlock('Orders')
  const cutOrders = () => {
    copiedInTab.keep(clipboardText(orders))
    markCut('main')
  }

  it('is taken once, by the diagram it was made in', () => {
    cutOrders()
    expect(takeReturningCut('main', orders)).toBe(true)
    expect(takeReturningCut('main', orders)).toBe(false)
    cutOrders()
    expect(takeReturningCut('other', orders)).toBe(false)
  })

  it('is not taken for other blocks with the same ids, which another tab copied', () => {
    cutOrders()
    expect(takeReturningCut('main', copyOfBlock('Billing'))).toBe(false)
  })

  it('is not taken back under an id that a policy record names only since the cut', () => {
    const recorded = { ...emptyModel(), policyRecords: [decision({ target: 'db1' })] }
    useDiagram.setState({ model: emptyModel() })
    cutOrders()
    useDiagram.setState({ model: recorded })
    expect(takeReturningCut('main', orders)).toBe(false)

    cutOrders()
    expect(takeReturningCut('main', orders)).toBe(true)
    useDiagram.setState({ model: emptyModel() })
  })

  it('is forgotten when what was copied is not a cut', () => {
    cutOrders()
    forgetCut()
    expect(takeReturningCut('main', orders)).toBe(false)
  })
})
