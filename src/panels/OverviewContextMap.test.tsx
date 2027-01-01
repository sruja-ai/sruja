import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { systemContextOf } from './systemOverview.ts'
import { OverviewContextMap, OverviewMapDetails } from './OverviewContextMap.tsx'
import { badgeAt, bundlesOf, ownEcho, settleZoom, sheetRoomOf, stepZoom } from './overviewContextDrawing.ts'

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
    expect(shown).toContain('6 around Payments platform: 2 people or apps, 3 outside, with the drawn joins between them. Choose one to see its connections.')
    // The drawing no longer promises a way out of the overview on its own: choosing shows the joins here.
    expect(shown).not.toContain('opens the drawing')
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
    expect(shown).toContain('Actual size of the context')
  })
})

describe('the words under the map', () => {
  const context = systemContextOf([paymentsTop()], packs)
  const store = context.participants.find((one) => one.name === 'Merchant store')!
  const hermit = context.participants.find((one) => one.name === 'Hermit')!
  const say = () => ''
  const sayBundle = () => ''

  it('offers the way out of the overview only where a participant can be opened', () => {
    const shown = renderToStaticMarkup(<OverviewMapDetails participant={store} joinsOf={[]} describeOf={say} describeBundleOf={sayBundle} onOpen={() => undefined} />)
    expect(shown).toContain('Open in diagram')
    expect(shown).toContain('aria-label="Open Merchant store in its diagram"')
    const withoutADiagram = renderToStaticMarkup(<OverviewMapDetails participant={{ ...store, target: null }} joinsOf={[]} describeOf={say} describeBundleOf={sayBundle} onOpen={() => undefined} />)
    expect(withoutADiagram).not.toContain('Open in diagram')
    const withoutAway = renderToStaticMarkup(<OverviewMapDetails participant={store} joinsOf={[]} describeOf={say} describeBundleOf={sayBundle} />)
    expect(withoutAway).not.toContain('Open in diagram')
  })

  it('says a participant with no joins of its own, and the hint while nothing is chosen', () => {
    const alone = renderToStaticMarkup(<OverviewMapDetails participant={hermit} joinsOf={[]} describeOf={say} describeBundleOf={sayBundle} />)
    expect(alone).toContain('has no direct connections.')
    expect(renderToStaticMarkup(<OverviewMapDetails joinsOf={[]} describeOf={say} describeBundleOf={sayBundle} />)).toContain('choose a participant to see its connections')
  })

  it('is not offered on the drawing itself: a box is chosen, the opening waits for the words under the map', () => {
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Payments platform" onOpen={() => undefined} />)
    expect(shown).not.toContain('Open in diagram')
    expect(shown).toContain('Activate to show its connections')
  })
})

describe('the joins that share a line', () => {
  const joins = [
    { id: 'sends', from: 'platform', to: 'carrier', label: 'sends' },
    { id: 'queues', from: 'platform', to: 'carrier', label: 'queues' },
    { id: 'retries', from: 'platform', to: 'carrier', label: 'retries' },
    { id: 'answers', from: 'carrier', to: 'platform', label: 'answers' },
  ]
  const names = new Map([['platform', 'Messaging'], ['carrier', 'Carrier']])
  const describeOf = ({ from, to, label }: (typeof joins)[number]) => `From ${names.get(from)} to ${names.get(to)}: ${label}`
  const describeBundleOf = (one: ReturnType<typeof bundlesOf>[number]) =>
    one.joins.length === 1 ? describeOf(one.joins[0]!) : `From ${names.get(one.from)} to ${names.get(one.to)}, ${one.joins.length} joins`
  const bundle = bundlesOf(joins)[0]!

  it('groups the joins that run the same way, and leaves the join that runs back on its own', () => {
    expect(bundlesOf(joins).map((one) => [one.id, one.joins.length])).toEqual([
      ['sends', 3],
      ['answers', 1],
    ])
  })

  it('does not fold two directions together when an id of its own carries an arrow', () => {
    const crossed = [
      { id: 'one', from: 'a->b', to: 'c', label: '' },
      { id: 'two', from: 'a', to: 'b->c', label: '' },
    ]
    expect(bundlesOf(crossed).map((one) => one.id)).toEqual(['one', 'two'])
  })

  it('says the line as the two ends and the count, and opens its list of joins in the words of each', () => {
    const folded = renderToStaticMarkup(
      <OverviewMapDetails bundle={bundle} joinsOf={[]} describeOf={describeOf} describeBundleOf={describeBundleOf} />,
    )
    expect(folded).toContain('From Messaging to Carrier, 3 joins.')
    expect(folded).toContain('aria-expanded="false"')
    expect(folded).toContain('Show all 3 joins')
    expect(folded).not.toContain(': sends')
    const open = renderToStaticMarkup(
      <OverviewMapDetails bundle={bundle} joinsOf={[]} describeOf={describeOf} describeBundleOf={describeBundleOf} open chosen="queues" onChooseJoin={() => undefined} />,
    )
    expect(open).toContain('Hide the joins')
    expect(open).toContain('aria-pressed="true"')
    for (const word of [': sends', ': queues', ': retries']) expect(open).toContain(word)
  })

  it('says a single join as its own words, with nothing to fold', () => {
    const shown = renderToStaticMarkup(
      <OverviewMapDetails bundle={bundlesOf([joins[3]!])[0]!} joinsOf={[]} describeOf={describeOf} describeBundleOf={describeBundleOf} />,
    )
    expect(shown).toContain('From Carrier to Messaging: answers')
    expect(shown).not.toContain('aria-expanded')
  })

  it('puts the count of a bundled line on the line itself', () => {
    const straight = { id: 'sends', from: 'a', to: 'b', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }
    expect(badgeAt(straight)).toEqual({ x: 5, y: 5 })
    // The badge sits where the curve runs at its middle, not on the control point that steers it.
    const bent = { ...straight, control: { x: 3, y: 4 } }
    expect(badgeAt(bent)).toEqual({ x: 4, y: 4.5 })
    const detour = { ...straight, points: [{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 20 }, { x: 100, y: 20 }, { x: 100, y: 10 }, { x: 100, y: 0 }] }
    expect(badgeAt(detour)).toEqual({ x: 50, y: 20 })
  })

  it('settles the zoom a change leaves behind, and arrives at its own size on a narrow sheet', () => {
    expect(settleZoom(true, 1.4, 0.8, false)).toBe(0.8)
    expect(settleZoom(false, 1.4, 0.8, false)).toBe(0.8)
    expect(settleZoom(false, 0.5, 0.8, false)).toBe(0.5)
    // Narrow: the drawing arrives readable at 100%, and the explicit Fit still answers below.
    expect(settleZoom(true, 1.4, 0.8, true)).toBe(1)
    expect(settleZoom(false, 1.4, 0.8, true)).toBe(0.8)
  })

  it('steps the zoom without enlarging what arrived fitted below the manual floor', () => {
    expect(stepZoom(1.2, -0.2)).toBe(1)
    expect(stepZoom(0.7, -0.2)).toBe(0.6)
    expect(stepZoom(0.3, -0.2)).toBe(0.3)
    expect(stepZoom(0.3, 0.2)).toBe(0.5)
    expect(stepZoom(2.3, 0.2)).toBe(2.4)
  })

  it('reads a measurement that only follows the drawing as its own echo, not as the room moving', () => {
    expect(ownEcho(false, 450, 450)).toBe(true)
    expect(ownEcho(false, 540, 450)).toBe(false)
    expect(ownEcho(true, 450, 450)).toBe(false)
  })

  it('keeps the usable room anchored to CSS max-height so zooming past the clamp never snaps back', () => {
    // Desktop 1440x900: 540px border-box max-height with 1px top/bottom border => 538px usable height,
    // regardless of whether the SVG currently renders at 365px (Fit) or 792px (Actual size).
    const desktopFitted = sheetRoomOf({ width: 725, height: 367, borderX: 2, borderY: 2, padX: 0, padY: 0, maxHeight: 540, borderBox: true })
    const desktopActual = sheetRoomOf({ width: 725, height: 540, borderX: 2, borderY: 2, padX: 0, padY: 0, maxHeight: 540, borderBox: true })
    expect(desktopFitted).toEqual({ width: 723, height: 538 })
    expect(desktopActual).toEqual(desktopFitted)

    // Mobile 390x844: fractional 62vh (523.28px) floors cleanly to 521px so sub-pixel clamping cannot snap zoom back.
    const mobileBefore = sheetRoomOf({ width: 358, height: 523, borderX: 2, borderY: 2, padX: 0, padY: 0, maxHeight: 523.28, borderBox: true })
    const mobileAfter = sheetRoomOf({ width: 358, height: 523.28, borderX: 2, borderY: 2, padX: 0, padY: 0, maxHeight: 523.28, borderBox: true })
    expect(mobileBefore).toEqual({ width: 356, height: 521 })
    expect(mobileAfter).toEqual(mobileBefore)

    // Content-box does not subtract border/padding from maxHeight; max-height: none falls back to measured height.
    expect(sheetRoomOf({ width: 400, height: 300, borderX: 2, borderY: 2, padX: 4, padY: 4, maxHeight: 500, borderBox: false })).toEqual({ width: 394, height: 500 })
    expect(sheetRoomOf({ width: 400, height: 300, borderX: 2, borderY: 2, padX: 0, padY: 0, maxHeight: Number.NaN, borderBox: true })).toEqual({ width: 398, height: 298 })
    expect(sheetRoomOf({ width: 0, height: 300, borderX: 2, borderY: 2, padX: 0, padY: 0, maxHeight: 540, borderBox: true })).toEqual({ width: 0, height: 0 })
  })
})

describe('the messaging drawing, where joins crowd one direction', () => {
  function messagingTop(): StoredDiagram {
    const nodes = [
      named('sender', 'user', 'Sender'),
      named('platform', 'softwareSystem', 'Messaging'),
      named('carrier', 'externalSystem', 'Carrier'),
      named('handset', 'externalSystem', 'Handset'),
    ]
    const joins = [
      { id: 'j1', from: 'sender', to: 'platform', props: { interaction: 'writes' } },
      { id: 'j2', from: 'platform', to: 'carrier', props: { interaction: 'sends' } },
      { id: 'j3', from: 'platform', to: 'carrier', props: { interaction: 'queues' } },
      { id: 'j4', from: 'platform', to: 'carrier', props: { interaction: 'retries' } },
      { id: 'j5', from: 'carrier', to: 'handset', props: { interaction: 'delivers' } },
      { id: 'j6', from: 'carrier', to: 'handset', props: { interaction: 'reports' } },
      { id: 'j7', from: 'handset', to: 'carrier', props: { interaction: 'acknowledges' } },
      { id: 'j8', from: 'carrier', to: 'platform', props: { interaction: 'answers' } },
      { id: 'j9', from: 'handset', to: 'platform', props: { interaction: 'reads' } },
    ]
    return {
      id: 'msg',
      name: 'Messaging',
      model: { ...model(nodes, joins), level: 'system-context' as const },
      viewport: { x: 0, y: 0, zoom: 1 },
      savedAt: 1,
      systemId: '',
      parent: null,
    }
  }

  it('draws nine joins as six lines, the two that crowd a direction carrying their counts', () => {
    const context = systemContextOf([messagingTop()], packs)
    const shown = renderToStaticMarkup(<OverviewContextMap context={context} systemName="Messaging" />)
    expect([...shown.matchAll(/overview-map__join/g)]).toHaveLength(6)
    expect([...shown.matchAll(/overview-map__count/g)]).toHaveLength(2)
    expect(shown).toContain('>3</text>')
    expect(shown).toContain('>2</text>')
    expect(shown).toMatch(/aria-label="From Messaging to Carrier, 3 joins"/)
    expect(shown).toMatch(/aria-label="From Carrier to Handset, 2 joins"/)
    // The join that runs back the other way keeps its own line, with its own words.
    expect(shown).toMatch(/aria-label="From Handset to Messaging: reads"/)
  })
})
