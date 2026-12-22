import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { systemContextOf } from './systemOverview.ts'
import { OverviewContextMap } from './OverviewContextMap.tsx'

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

const packs = (): readonly PackManifest[] => [core]

/** An authored context like the payments example. */
function paymentsTop(): StoredDiagram {
  const nodes = [
    named('shopper', 'user', 'Shopper'),
    named('store', 'externalSystem', "Merchant store"),
    named('platform', 'softwareSystem', 'Payments platform'),
    named('network', 'externalSystem', 'Card network'),
    named('issuer', 'externalSystem', 'Issuing bank'),
    named('hermit', 'user', 'Hermit'),
  ]
  return {
    id: 'top',
    name: 'Payments platform',
    model: {
      ...model(nodes, [
        { id: 'e1', from: 'shopper', to: 'store', props: { interaction: 'uses' } },
        { id: 'e2', from: 'store', to: 'platform', props: {} },
        { id: 'e3', from: 'platform', to: 'network', props: { interaction: 'sends' } },
        { id: 'e4', from: 'network', to: 'issuer', props: { interaction: 'sends' } },
      ]),
      level: 'system-context' as const,
    },
    viewport: { x: 0, y: 0, zoom: 1 },
    savedAt: 1,
    systemId: '',
    parent: null,
  }
}

describe('the drawing of the context', () => {
  const context = systemContextOf([paymentsTop()], packs)

  it('says what it shows, so a screen reader need not read the drawing', () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" />)
    expect(shown).toContain('role="group"')
    expect(shown).toContain('aria-live="polite"')
    expect(shown).toContain('6 around Payments platform: 2 people or apps, 3 outside, with the drawn joins between them.')
  })

  it('draws every participant by name, with the role of each under it', () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" />)
    for (const name of ['Shopper', 'Payments platform', 'Card network', 'Issuing bank', 'Hermit']) expect(shown).toContain(`>${name}</text>`)
    expect(shown).toContain('This system')
    expect(shown).toContain('User')
    expect(shown).toContain('External system')
  })

  it('names each participant with the words drawn in its box, in the same order', () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" />)
    const groups = [...shown.matchAll(/<g [^>]*aria-label="([^"]*)"[^>]*>(.*?)<\/g>/g)]
    expect(groups).toHaveLength(6)
    for (const [, label, inside] of groups) {
      const visible = inside!.split(/<[^>]*>/).join('').trim()
      expect(label!.replaceAll(',', '')).toContain(visible)
    }
    expect(shown).toContain('aria-label="Shopper, User, ')
  })

  it('keeps the name clear of the line under it in every box, the system of a derived context included', () => {
    const derived = systemContextOf([{ ...paymentsTop(), name: 'Orders', model: model([named('api', 'service', 'Orders API'), named('mail', 'externalSystem', 'Email provider')], [{ id: 'e1', from: 'api', to: 'mail', props: {} }]) }], packs)
    const shown = renderToStaticMarkup(<OverviewContextMap context={derived} systemName="Orders" />)
    const lines = [...shown.matchAll(/overview-map__name" x="[\d.]+" y="([\d.]+)".*?overview-map__role" x="[\d.]+" y="([\d.]+)"/g)]
    expect(lines.length).toBeGreaterThan(1)
    for (const [, nameAt, roleAt] of lines) expect(Number(roleAt) - Number(nameAt)).toBe(20)
  })

  it('sets a long name on two lines inside its box, and says the whole of it by name', () => {
    const long = 'Regional appointment booking and reminders platform for every hospital'
    const top = paymentsTop()
    const wide = systemContextOf([{ ...top, model: { ...top.model, nodes: top.model.nodes.map((one) => (one.id === 'network' ? { ...one, name: long } : one)) } }], packs)
    const shown = renderToStaticMarkup(<OverviewContextMap context={wide} systemName="Payments platform" />)
    expect(shown).toContain(`aria-label="${long}, External system`)
    const drawn = [...shown.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)].map(([, line]) => line!)
    expect(drawn).toHaveLength(2)
    expect(drawn[0]).toBe('Regional appointment')
    expect(drawn[1]).toMatch(/…$/)
  })

  it('marks the indirect ones, the system, and the ones drawn alone', () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" />)
    expect(shown).toContain('is-indirect')
    expect(shown).toContain('is-system')
    expect(shown).toContain('is-alone')
  })

  it("says a join's words when the join is asked for, and keeps the first glance quiet", () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" />)
    // The first glance holds no words; each join is a focusable ask that carries them.
    expect(shown).not.toContain('>uses</text>')
    expect(shown).toMatch(/role="button" aria-label="From Shopper to Merchant store: uses"/)
    expect(shown).toMatch(/aria-label="From Card network to Issuing bank: sends"/)
    expect(shown).toContain('marker-end="url(#overview-map-arrow)"')
  })

  it('offers the zoom on buttons of its own, for the keyboard', () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" />)
    expect(shown).toContain('Zoom out of the context')
    expect(shown).toContain('Zoom into the context')
    expect(shown).toContain('Fit the context to its sheet')
  })
})
