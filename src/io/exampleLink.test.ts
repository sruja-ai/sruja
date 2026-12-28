import { describe, expect, it } from 'vitest'
import { titleOf } from './drawings.ts'
import { exampleLinkIn, talkAskedIn, withoutExample } from './exampleLink.ts'

describe('an example named in the address', () => {
  it('is read from ?example=<id>, with &present=1 to open straight into a talk of it', () => {
    expect(exampleLinkIn('?example=order-saga')).toEqual({ id: 'order-saga', present: false })
    expect(exampleLinkIn('?example=orders&present=1')).toEqual({ id: 'orders', present: true })
    // In either order, and with the rest of the address left to itself.
    expect(exampleLinkIn('?present=1&example=gcp-data-lake')).toEqual({ id: 'gcp-data-lake', present: true })
    expect(exampleLinkIn('?utm_source=mail&example=maps&present=0')).toEqual({ id: 'maps', present: false })
  })

  it('is not there where nothing is named', () => {
    expect(exampleLinkIn('')).toBeNull()
    expect(exampleLinkIn('?present=1')).toBeNull()
    expect(exampleLinkIn('?example=')).toBeNull()
    expect(exampleLinkIn('?example=%20')).toBeNull()
  })

  it('is taken out of the address whole, with its talk, and all else left as it was', () => {
    expect(withoutExample('?example=maps')).toBe('')
    expect(withoutExample('?example=maps&present=1')).toBe('')
    expect(withoutExample('?present=1&example=maps')).toBe('')
    // `d` and `b` name a diagram and block of the example, so they go with it.
    expect(withoutExample('?a=1&example=maps&present=1&d=leaf&b=svc1')).toBe('?a=1')
    expect(withoutExample('?a=1&b=2')).toBe('?a=1&b=2')
  })

  it('names the diagram and block of the example to land on', () => {
    expect(exampleLinkIn('?example=orders&d=top&b=api')).toMatchObject({ id: 'orders', diagram: 'top', block: 'api' })
    expect(exampleLinkIn('?example=orders&d=top')).toMatchObject({ id: 'orders', diagram: 'top' })
  })

  it('reads &review=1 and strips it with the example', () => {
    expect(exampleLinkIn('?example=checkout-incident&review=1')).toEqual({ id: 'checkout-incident', present: false, review: true })
    expect(exampleLinkIn('?example=checkout-incident&review=0')).toEqual({ id: 'checkout-incident', present: false })
    expect(withoutExample('?a=1&example=checkout-incident&review=1')).toBe('?a=1')
  })

  it('is asked for on its own by a link to a shared diagram', () => {
    expect(talkAskedIn('?present=1')).toBe(true)
    expect(talkAskedIn('?present=0')).toBe(false)
    expect(talkAskedIn('?present=true')).toBe(false)
    expect(talkAskedIn('')).toBe(false)
  })
})

describe('what a shipped drawing is called', () => {
  it('is its file name as words', () => {
    expect(titleOf('order-saga')).toBe('Order saga')
    expect(titleOf('maps')).toBe('Maps')
    expect(titleOf('notification-fanout')).toBe('Notification fanout')
  })

  it('keeps the capitals of a few short names', () => {
    expect(titleOf('code-hosting-ci')).toBe('Code hosting CI')
    expect(titleOf('ml-platform')).toBe('ML platform')
    expect(titleOf('payments-api')).toBe('Payments API')
    expect(titleOf('multi-tenant-saas')).toBe('Multi-tenant SaaS')
  })
})
