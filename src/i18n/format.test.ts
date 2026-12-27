import { describe, expect, it } from 'vitest'
import { formatMessage, parseMessage } from './format.ts'

describe('formatting a message', () => {
  it('replaces named values and leaves unknown or malformed braces alone', () => {
    expect(formatMessage('No block matches "{query}".', { query: 'ledger' }, 'en')).toBe('No block matches "ledger".')
    expect(formatMessage('Joined from {name}', { name: 'Orders API' }, 'en')).toBe('Joined from Orders API')
    expect(formatMessage('Missing {other}', {}, 'en')).toBe('Missing {other}')
  })

  it('uses the locale plural category and substitutes # with the count', () => {
    const message = '{count, plural, one {# block} other {# blocks}}'
    expect(formatMessage(message, { count: 1 }, 'en')).toBe('1 block')
    expect(formatMessage(message, { count: 0 }, 'en')).toBe('0 blocks')
    expect(formatMessage(message, { count: 3 }, 'en')).toBe('3 blocks')
  })

  it('supports locale-specific plural categories and falls back to other', () => {
    const spanish = '{count, plural, one {# bloque} many {# bloques} other {# bloques}}'
    expect(formatMessage(spanish, { count: 1 }, 'es')).toBe('1 bloque')
    expect(formatMessage(spanish, { count: 1_000_000 }, 'es')).toBe('1000000 bloques')
    const onlyOther = '{count, plural, other {# items}}'
    expect(formatMessage(onlyOther, { count: 1 }, 'en')).toBe('1 items')
  })

  it('chooses a select branch and falls back to other', () => {
    const message = '{kind, select, file {File} link {Link} other {Other}}'
    expect(formatMessage(message, { kind: 'file' }, 'en')).toBe('File')
    expect(formatMessage(message, { kind: 'link' }, 'en')).toBe('Link')
    expect(formatMessage(message, { kind: 'unknown' }, 'en')).toBe('Other')
    expect(formatMessage('{kind, select, other {Only}}', { kind: 'x' }, 'en')).toBe('Only')
  })

  it('parses a message into text, values, plural and select parts', () => {
    const parsed = parseMessage('{count, plural, one {# block} other {# blocks}}')
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({ type: 'plural', name: 'count' })
  })
})
