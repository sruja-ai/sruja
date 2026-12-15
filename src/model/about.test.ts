import { describe, expect, it } from 'vitest'
import { aboutLinks, cleanAbout, safeHref } from './about.ts'
import { updateBlock } from './ops.ts'
import { parseModel } from './validate.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'

describe('block About metadata (spec 19, N.5)', () => {
  it('stores nothing when all fields are empty or whitespace', () => {
    const start = model([node('svc1', 'service')])
    const set = updateBlock(start, 'svc1', { about: { owner: '  Payments team  ', runbook: 'https://wiki.example.com/pay' } })
    expect(set.nodes[0]?.about).toEqual({ owner: 'Payments team', runbook: 'https://wiki.example.com/pay' })

    const cleared = updateBlock(set, 'svc1', { about: { owner: '   ', runbook: '' } })
    expect(cleared.nodes[0]?.about).toBeUndefined()
    expect('about' in cleared.nodes[0]!).toBe(false)
  })

  it('rejects non-http(s) URLs when building clickable links', () => {
    expect(safeHref('https://github.com/org/repo')).toBe('https://github.com/org/repo')
    expect(safeHref('http://localhost:3000')).toBe('http://localhost:3000')
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('data:text/html,hi')).toBeNull()
    expect(aboutLinks({ owner: 'Team', repository: 'javascript:bad', docs: 'https://docs.example.com' })).toEqual([
      { key: 'docs', label: 'Docs', href: 'https://docs.example.com' },
    ])
  })

  it('round-trips through parseModel while keeping unknown about keys out', async () => {
    expect(cleanAbout({ owner: ' Core ', extra: 'ignored' })).toEqual({ owner: 'Core' })
    const raw = {
      ...model([{ ...node('svc1', 'service'), about: { owner: 'Core', api: 'https://api.example.com/spec.yaml' } }]),
    }
    const parsed = await parseModel(raw, [core])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.model.nodes[0]?.about).toEqual({ owner: 'Core', api: 'https://api.example.com/spec.yaml' })
  })
})
