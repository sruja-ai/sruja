import { describe, expect, it } from 'vitest'
import { aboutLinks, aboutValueOf, cleanAbout, resolveAbout, resolvedAboutOf, safeHref } from './about.ts'
import { updateBlock } from './ops.ts'
import { parseModel } from './validate.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from './types.ts'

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

describe('resolved about with inheritance (roadmap #166)', () => {
  const svc = { ...node('svc1', 'service'), name: 'Orders API' }
  const zone = { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' } }
  const region = { ...node('region1', 'group'), name: 'EU region', props: { kind: 'region' } }

  /** zone1 sits inside region1, svc1 sits inside zone1, and a sibling sits at the top level. */
  const nested = (diagramAbout?: Model['about']): Model => ({
    ...model([region, zone, { ...svc, parent: 'zone1' }, node('sibling', 'service')]),
    about: diagramAbout,
  })

  it("the block's own value wins and names the block as its source", () => {
    const m = model([{ ...svc, about: { owner: 'Checkout team' } }])
    const resolved = resolveAbout(m.nodes, m.about, 'svc1')
    expect(aboutValueOf(resolved, 'owner')).toBe('Checkout team')
    expect(resolved.owner?.source).toEqual({ kind: 'block' })
  })

  it('a field the block does not name comes from the nearest parent group, by name', () => {
    const m = model([{ ...zone, about: { owner: 'Data team' } }, { ...svc, parent: 'zone1' }])
    const resolved = resolveAbout(m.nodes, m.about, 'svc1')
    expect(aboutValueOf(resolved, 'owner')).toBe('Data team')
    expect(resolved.owner?.source).toEqual({ kind: 'group', id: 'zone1', name: 'Raw zone' })
  })

  it('a grandparent group answers before the diagram does', () => {
    const m = {
      ...model([
        { ...region, about: { owner: 'Platform team' } },
        { ...zone, parent: 'region1' },
        { ...svc, parent: 'zone1' },
      ]),
      about: { owner: 'Diagram owner' },
    }
    const resolved = resolveAbout(m.nodes, m.about, 'svc1')
    expect(aboutValueOf(resolved, 'owner')).toBe('Platform team')
    expect(resolved.owner?.source).toEqual({ kind: 'group', id: 'region1', name: 'EU region' })
  })

  it("the diagram's defaults answer last, for every block without a nearer answer", () => {
    const m = nested({ owner: 'Diagram owner' })
    expect(aboutValueOf(resolveAbout(m.nodes, m.about, 'svc1'), 'owner')).toBe('Diagram owner')
    expect(resolveAbout(m.nodes, m.about, 'svc1').owner?.source).toEqual({ kind: 'diagram' })
    expect(aboutValueOf(resolveAbout(m.nodes, m.about, 'sibling'), 'owner')).toBe('Diagram owner')
  })

  it('fields resolve independently: an overridden runbook beside an inherited owner', () => {
    const m = {
      ...model([{ ...zone, about: { owner: 'Data team', runbook: 'https://wiki.example.com/zone' } }, { ...svc, parent: 'zone1', about: { runbook: 'https://wiki.example.com/orders' } }]),
      about: { dashboard: 'https://grafana.example.com/system' },
    }
    const resolved = resolveAbout(m.nodes, m.about, 'svc1')
    expect(aboutValueOf(resolved, 'owner')).toBe('Data team')
    expect(resolved.owner?.source).toEqual({ kind: 'group', id: 'zone1', name: 'Raw zone' })
    expect(aboutValueOf(resolved, 'runbook')).toBe('https://wiki.example.com/orders')
    expect(resolved.runbook?.source).toEqual({ kind: 'block' })
    expect(aboutValueOf(resolved, 'dashboard')).toBe('https://grafana.example.com/system')
    expect(resolved.dashboard?.source).toEqual({ kind: 'diagram' })
  })

  it("a sibling's own dashboard never supplies what is missing", () => {
    const m = model([zone, { ...node('sibling', 'service'), about: { dashboard: 'https://grafana.example.com/sibling' } }, { ...svc, parent: 'zone1' }])
    expect(resolveAbout(m.nodes, m.about, 'svc1').dashboard).toBeUndefined()
  })

  it('an unknown block id resolves to nothing, and a chain that leaves the model stops', () => {
    expect(resolveAbout(nested().nodes, nested().about, 'nobody')).toEqual({})
    const looping = model([{ ...svc, parent: 'zone1' }, { ...zone, parent: 'svc1' }])
    expect(aboutValueOf(resolveAbout(looping.nodes, looping.about, 'svc1'), 'owner')).toBeUndefined()
  })

  it('a group resolves from its own parents and the diagram, never from its children', () => {
    const m = {
      ...model([{ ...region, about: { owner: 'Platform team' } }, { ...zone, parent: 'region1' }, svc]),
      about: { runbook: 'https://wiki.example.com/system' },
    }
    const resolved = resolveAbout(m.nodes, m.about, 'zone1')
    expect(aboutValueOf(resolved, 'owner')).toBe('Platform team')
    expect(aboutValueOf(resolved, 'runbook')).toBe('https://wiki.example.com/system')
  })

  it('clearing an override restores the inherited value, per field', () => {
    const start: Model = model([
      { ...zone, about: { owner: 'Data team' } },
      { ...svc, parent: 'zone1', about: { owner: 'Checkout team', runbook: 'https://wiki.example.com/orders' } },
    ])
    const cleared = updateBlock(start, 'svc1', { about: { owner: '' } })
    expect(cleared.nodes[1]?.about).toEqual({ runbook: 'https://wiki.example.com/orders' })
    expect(aboutValueOf(resolveAbout(cleared.nodes, cleared.about, 'svc1'), 'owner')).toBe('Data team')
    expect(aboutValueOf(resolveAbout(cleared.nodes, cleared.about, 'svc1'), 'runbook')).toBe('https://wiki.example.com/orders')
  })

  it('resolvedAboutOf reads a whole model, and old files without a diagram about resolve the same as today', () => {
    const old = model([{ ...zone, about: { owner: 'Data team' } }, { ...svc, parent: 'zone1' }])
    expect(aboutValueOf(resolvedAboutOf(old, 'svc1'), 'owner')).toBe('Data team')
    expect('about' in old).toBe(false)
  })

  it('a diagram about round-trips through parseModel, cleaned; a file without one gains no key', async () => {
    const withAbout = { ...nested({ owner: '  Payments team  ', dashboard: '   ' }) }
    const parsed = await parseModel(JSON.parse(JSON.stringify(withAbout)), [core])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.model.about).toEqual({ owner: 'Payments team' })

    const without = JSON.parse(JSON.stringify(model([svc])))
    const plain = await parseModel(without, [core])
    expect(plain.ok).toBe(true)
    if (!plain.ok) return
    expect('about' in plain.model).toBe(false)
  })
})

describe('a group reading its own words (whole-PR review)', () => {
  it('a group says its own About as its own, not as inherited from itself', () => {
    const m = model([{ ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' }, about: { owner: 'Data team' } }])

    const resolved = resolveAbout(m.nodes, m.about, 'zone1')

    expect(resolved.owner?.source).toEqual({ kind: 'block' })
  })
})
