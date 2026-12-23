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

  it.each([null, 'x', [], { diagrams: 'x' }, { diagrams: [null, { model: 4 }] }, { nodes: [null, 4] }])('gives an empty entry for %j', (published) => {
    expect(directoryEntryOf(published)).toEqual({ purpose: '', team: '', blocks: [] })
  })
})
