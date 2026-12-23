import { describe, expect, it } from 'vitest'
import { directoryEntryOf } from './directoryEntry.ts'

const block = (id: string, name: string, more = {}) => ({ id, name, type: 'service', props: { secret: 'x' }, notes: 'private', ...more })

describe('the directory entry of a published diagram', () => {
  it('has the purpose, the owner and where each block is, and nothing else of the file', () => {
    const bundle = {
      version: 2,
      diagrams: [
        { id: 'top', name: 'Shop', model: { overview: { purpose: ' Sells \n things ' }, about: { owner: 'Web team', runbook: 'https://x.example' }, nodes: [block('pay', 'Payments')], comments: [{ text: 'private' }] } },
        { id: 'in', name: 'Payments, inside', model: { overview: { purpose: 'Other' }, nodes: [block('ledger', 'Ledger')] } },
      ],
    }
    expect(directoryEntryOf(bundle)).toEqual({
      purpose: 'Sells things',
      team: 'Web team',
      blocks: [
        { diagram: 'top', diagramName: 'Shop', block: 'pay', name: 'Payments' },
        { diagram: 'in', diagramName: 'Payments, inside', block: 'ledger', name: 'Ledger' },
      ],
    })
  })

  it('reads a diagram published on its own, and leaves out what is not a service of its own', () => {
    const nodes = [block('pay', 'Payments'), block('g', 'Zone', { type: 'group' }), block('n', 'Note', { type: 'note' }), block('s', 'Copy', { standIn: { diagram: 'd', block: 'b' } }), block('', 'No id'), block('x', ' ')]
    expect(directoryEntryOf({ version: 1, nodes }).blocks).toEqual([{ block: 'pay', name: 'Payments' }])
  })

  it('keeps an entry small', () => {
    const entry = directoryEntryOf({ about: { owner: 'o'.repeat(900) }, nodes: Array.from({ length: 900 }, (_, at) => block(`b${at}`, 'n'.repeat(900))) })
    expect([entry.team.length, entry.blocks.length, entry.blocks[0]?.name.length]).toEqual([100, 300, 80])
  })

  it('stops at a size, however long the names are when written as JSON', () => {
    const entry = directoryEntryOf({ nodes: Array.from({ length: 300 }, (_, at) => block(`b${at}`, '\u0001'.repeat(80))) })
    expect(entry.blocks.length).toBeGreaterThan(50)
    expect(JSON.stringify(entry).length).toBeLessThan(33_000)
  })

  it('names no address of a person', () => {
    const entry = (owner: string, purpose = '') => directoryEntryOf({ overview: { purpose }, about: { owner }, nodes: [] })
    expect(entry('ana@example.com').team).toBe('')
    expect(entry('Payments team <pay@example.com>', 'Ask ana@example.com, or bo@example.com first')).toMatchObject({ team: 'Payments team', purpose: 'Ask , or first' })
    const named = directoryEntryOf({ diagrams: [{ id: 'top', name: 'Top (ana@example.com)', model: { nodes: [block('a', 'Ledger, ana@example.com'), block('b', 'bo@example.com'), block('c', 'Sales @ Acme')] } }] })
    expect(named.blocks).toEqual([{ diagram: 'top', diagramName: 'Top', block: 'a', name: 'Ledger,' }, { diagram: 'top', diagramName: 'Top', block: 'c', name: 'Sales @ Acme' }])
  })

  it('reads a very long text without an address in one go', () => {
    const started = performance.now()
    for (const purpose of ['a'.repeat(500_000), '< '.repeat(250_000), '('.repeat(500_000)]) directoryEntryOf({ overview: { purpose }, nodes: [] })
    expect(performance.now() - started).toBeLessThan(1_000)
  })

  it.each([null, 'x', [], { diagrams: 'x' }, { diagrams: [null, { model: 4 }] }, { nodes: [null, 4] }])('gives an empty entry for %j', (published) => {
    expect(directoryEntryOf(published)).toEqual({ purpose: '', team: '', blocks: [] })
  })
})
