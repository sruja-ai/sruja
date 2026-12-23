import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { addExternalLink, cleanExternalLinks, externalLinksOf, hasExternalLinks, otherPlacesOfLink, readExternalUrl, removeExternalLink, withoutExternalLinks } from './externalLinks.ts'
import { duplicateFlow, renameFlow } from './flows.ts'
import type { Flow, Model } from './types.ts'
import { parseModel } from './validate.ts'

const BLOCK = { kind: 'block', id: 'svc1' } as const
const CONNECTION = { kind: 'connection', id: 'e1' } as const
const DIAGRAM = { kind: 'diagram' } as const
const FLOW = { kind: 'flow', id: 'flow1' } as const

const drawing = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')])

async function reopened(raw: unknown) {
  const read = await parseModel(JSON.parse(JSON.stringify(raw)), [core])
  if (!read.ok) throw new Error(read.errors.join('; '))
  return read
}

describe('reading an address someone pasted', () => {
  it.each([
    ['https://acme.atlassian.net/browse/PAY-42?focusedId=7#comment-7', 'acme.atlassian.net'],
    ['https://linear.app/acme/issue/PAY-42/retry-the-charge', 'linear.app'],
    ['https://github.com/acme/pay/issues/42', 'github.com'],
    ['http://tracker.internal:8080/t/42?view=a%20b&x=%C3%A9#top', 'tracker.internal:8080'],
  ])('keeps %s exactly and names its host', (url, host) => {
    expect(readExternalUrl(`  ${url}\n`)).toEqual({ ok: true, url, host })
  })

  it.each([
    ['', 'empty'],
    ['tracker.internal/t/42', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['data:text/html,hi', 'scheme'],
    ['java\nscript:alert(1)', 'shape'],
    ['https://', 'shape'],
    ['https://a.example/one two', 'shape'],
    ['https://a.example/\u202Egnp.exe', 'shape'],
    ['https://ada:secret@tracker.internal/t/42', 'credentials'],
    ['https://ada@tracker.internal/t/42', 'credentials'],
    ['https://@tracker.internal/t/42', 'credentials'],
  ])('refuses %j', (text, reason) => {
    expect(readExternalUrl(text)).toEqual({ ok: false, reason })
  })

  it('names the real host of a lookalike address', () => {
    const read = readExternalUrl('https://gіthub.com/acme')
    expect(read.ok && read.host).toMatch(/^xn--/)
  })
})

describe('the links on a block, a connection or the diagram', () => {
  it('attaches several to each, with a label only where one was given', () => {
    let next: Model = drawing()
    for (const target of [BLOCK, CONNECTION, DIAGRAM]) {
      next = addExternalLink(next, target, { url: 'https://a.example/1', label: '  First  ' })
      next = addExternalLink(next, target, { url: 'https://a.example/2', label: ' ' })
      expect(externalLinksOf(next, target)).toEqual([{ url: 'https://a.example/1', label: 'First' }, { url: 'https://a.example/2' }])
    }
  })

  it('leaves the model alone for an address already there, one that is refused, and a target that is gone', () => {
    const once = addExternalLink(drawing(), BLOCK, { url: 'https://a.example/1' })
    expect(addExternalLink(once, BLOCK, { url: ' https://a.example/1 ', label: 'Again' })).toBe(once)
    expect(addExternalLink(once, BLOCK, { url: 'javascript:alert(1)' })).toBe(once)
    expect(addExternalLink(once, { kind: 'block', id: 'gone' }, { url: 'https://a.example/2' })).toBe(once)
  })

  it('takes one away, and leaves nothing in the file after the last', () => {
    for (const target of [BLOCK, CONNECTION, DIAGRAM]) {
      const once = addExternalLink(drawing(), target, { url: 'https://a.example/1' })
      expect(removeExternalLink(once, target, 'https://a.example/1')).toEqual(drawing())
      expect(removeExternalLink(once, target, 'https://a.example/9')).toBe(once)
    }
  })

  it('strips them from every place a copy could carry them', () => {
    let next: Model = { ...drawing(), flows: [{ id: 'f1', name: 'Pay', steps: [] }] }
    expect(hasExternalLinks(next)).toBe(false)
    const plain = next
    for (const target of [BLOCK, CONNECTION, DIAGRAM]) {
      const linked = addExternalLink(next, target, { url: 'https://a.example/1' })
      expect(hasExternalLinks(linked)).toBe(true)
      next = linked
    }
    const flow = { ...next.flows![0]!, externalLinks: [{ url: 'https://a.example/flow' }] }
    expect(withoutExternalLinks({ ...next, flows: [flow] })).toEqual(plain)
    expect(hasExternalLinks({ ...plain, flows: [flow] })).toBe(true)
  })
})

describe('links in a file', () => {
  it('come back the same when the file is opened again', async () => {
    let next: Model = drawing()
    for (const target of [BLOCK, CONNECTION, DIAGRAM]) next = addExternalLink(next, target, { url: 'https://a.example/é?q=“x”&y=%2F#z', label: 'Größe 决定' })

    const read = await reopened(next)
    for (const target of [BLOCK, CONNECTION, DIAGRAM]) expect(externalLinksOf(read.model, target)).toEqual(externalLinksOf(next, target))
    expect(read.warnings).toEqual([])
  })

  it('leaves out one that cannot be opened safely or is repeated, without quoting it, and opens the rest', async () => {
    const good = { url: 'https://a.example/1' }
    const read = await reopened({
      ...drawing(),
      nodes: [{ ...node('svc1', 'service'), externalLinks: [{ url: 'https://ada:secret@a.example/' }, good, good, { url: 'javascript:alert(1)' }] }, node('db1', 'database')],
      externalLinks: [{ url: 'ftp://a.example/' }],
    })
    expect(externalLinksOf(read.model, BLOCK)).toEqual([good])
    expect(read.model).not.toHaveProperty('externalLinks')
    expect(read.warnings).toHaveLength(3)
    expect(read.warnings.join('\n')).not.toMatch(/secret|javascript|ftp/)
  })

  it('keeps the first of each address, with its label, in order, however many there are', () => {
    const many = Array.from({ length: 50_000 }, (_, index) => ({ url: `https://a.example/${index}`, label: `Item ${index}` }))
    const repeated = many.map(({ url }) => ({ url, label: 'Again' }))
    expect(cleanExternalLinks([...many, ...repeated])).toEqual(many)
  })
})

describe('the other places of a link', () => {
  const url = 'https://tracker.internal/42'
  const link = { url }
  const linked = (): Model => {
    const drawn = model([node('svc1', 'service'), node('svc2', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1'), edge('svc2', 'db1', {}, 'e2')])
    const names: Record<string, string> = { svc1: 'Checkout', svc2: 'Refunds', db1: 'Payments' }
    for (const one of drawn.nodes) one.name = names[one.id]!
    return [BLOCK, { kind: 'block', id: 'db1' } as const, CONNECTION].reduce((next, target) => addExternalLink(next, target, link), drawn)
  }
  const named = (drawn: Model, from: Parameters<typeof otherPlacesOfLink>[2], address = url) => otherPlacesOfLink(drawn, address, from).map((place) => place.name)

  it('names blocks and connections, and leaves out the place asked from', () => {
    expect(named(linked(), BLOCK)).toEqual(['Payments', 'Checkout → Payments'])
    expect(named(linked(), CONNECTION)).toEqual(['Checkout', 'Payments'])
  })

  it('names the diagram, and leaves it out when asked from it', () => {
    const drawn = addExternalLink(linked(), DIAGRAM, link)
    expect(named(drawn, BLOCK)[0]).toBe('The diagram itself')
    expect(named(drawn, DIAGRAM)).toEqual(['Checkout', 'Payments', 'Checkout → Payments'])
  })

  it('compares whole addresses', () => {
    const drawn = addExternalLink(linked(), { kind: 'block', id: 'svc2' }, { url: `${url}#comment` })
    expect(named(drawn, BLOCK)).not.toContain('Refunds')
    expect(named(drawn, { kind: 'block', id: 'svc2' }, `${url}#comment`)).toEqual([])
  })

  it('tells places with the same name apart by id, and names an unnamed block by its id', () => {
    const drawn = linked()
    drawn.nodes[2]!.name = 'Checkout'
    expect(named(drawn, CONNECTION)).toEqual(['Checkout (svc1)', 'Checkout (db1)'])
    drawn.nodes[2]!.name = ' '
    expect(named(drawn, CONNECTION)).toEqual(['Checkout', 'db1'])
  })

  it('lists a scenario by name, and leaves it out when asked from it', () => {
    const drawn = addExternalLink({ ...linked(), flows: [{ id: 'flow1', name: 'Pay', steps: [] }, { id: 'flow2', name: 'Refund', steps: [] }] }, FLOW, link)
    expect(otherPlacesOfLink(drawn, url, BLOCK).at(-1)).toEqual({ target: FLOW, name: 'Scenario: Pay' })
    expect(named(drawn, FLOW)).toEqual(['Checkout', 'Payments', 'Checkout → Payments'])
  })
})

describe('links on a flow', () => {
  const url = 'https://tracker.internal/42'
  const link = { url, label: 'Plan' }
  const withFlow = (externalLinks?: unknown): Model => ({ ...drawing(), flows: [{ id: 'flow1', name: 'Pay', steps: [], ...(externalLinks === undefined ? {} : { externalLinks }) } as Flow] })

  it('are attached, survive renaming and copying the flow, and are taken away without a trace', () => {
    const drawn = addExternalLink(withFlow(), FLOW, link)
    const copied = duplicateFlow(renameFlow(drawn, 'flow1', 'Pay by card'), 'flow1')
    expect(copied.flows?.map((flow) => flow.externalLinks)).toEqual([[link], [link]])
    expect(copied.flows?.[1]?.externalLinks).not.toBe(copied.flows?.[0]?.externalLinks)
    expect(removeExternalLink(drawn, FLOW, url)).toEqual(withFlow())
    expect(addExternalLink(withFlow(), { kind: 'flow', id: 'gone' }, link)).toEqual(withFlow())
  })

  it('come back from a file, without the unsafe ones and without quoting them', async () => {
    const read = await reopened(withFlow([link, { url: 'https://ann:hunter2@tracker.internal/1' }, { url: 'javascript:alert(1)' }, null]))
    expect(externalLinksOf(read.model, FLOW)).toEqual([link])
    expect(read.warnings.filter((warning) => warning.startsWith('flows[0].externalLinks['))).toHaveLength(3)
    expect(read.warnings.join()).not.toMatch(/hunter2|alert/)
    const malformed = await reopened(withFlow('no'))
    expect(malformed.model.flows).toEqual([{ id: 'flow1', name: 'Pay', steps: [] }])
    expect(malformed.warnings).toContain('flows[0].externalLinks: is not a list, so it is left out')
  })

  it.each(['no', [null, { url: 'javascript:alert(1)' }, link]])('are checked when read from a diagram an older version saved unchecked', (saved) => {
    const drawn = withFlow(saved)
    const links = externalLinksOf(drawn, FLOW)
    expect(links).toEqual(Array.isArray(saved) ? [link] : [])
    // The panel reads this on every change, so the same flow gives the same list.
    expect(externalLinksOf(drawn, FLOW)).toBe(links)
    expect(otherPlacesOfLink(drawn, url, BLOCK)).toHaveLength(links.length)
  })
})
