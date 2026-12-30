import { describe, expect, it } from 'vitest'
import { placeFloatingLabels, syncFloatingLabels } from './floatingLabels.ts'
import type { FloatingLabelTarget, ScreenRect } from './floatingLabels.ts'

function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)
}

describe('floating label placement', () => {
  const bounds = { w: 600, h: 400 }

  it('places a label just above its block when space allows', () => {
    const target: FloatingLabelTarget = { id: 'a', text: 'API gateway', rect: { x: 200, y: 150, w: 60, h: 16 }, labelW: 90, labelH: 20, primary: true }
    const [placed] = placeFloatingLabels([target], [target.rect], bounds)
    expect(placed).toBeDefined()
    expect(placed!.placed.y).toBeLessThan(target.rect.y)
    expect(overlaps(placed!.placed, target.rect)).toBe(false)
  })

  it('places below when another focused block blocks the space above', () => {
    const upper: ScreenRect = { x: 180, y: 120, w: 100, h: 24 }
    const target: FloatingLabelTarget = { id: 'b', text: 'Slot cache', rect: { x: 200, y: 150, w: 60, h: 16 }, labelW: 80, labelH: 20, primary: false }
    const [placed] = placeFloatingLabels([target], [upper, target.rect], bounds)
    expect(placed).toBeDefined()
    expect(placed!.placed.y).toBeGreaterThanOrEqual(target.rect.y + target.rect.h)
    expect(overlaps(placed!.placed, upper)).toBe(false)
    expect(overlaps(placed!.placed, target.rect)).toBe(false)
  })

  it('avoids overlapping both focused blocks and previously placed labels', () => {
    const targets: FloatingLabelTarget[] = [
      { id: 'a', text: 'Appointment service', rect: { x: 200, y: 150, w: 50, h: 16 }, labelW: 130, labelH: 20, primary: true },
      { id: 'b', text: 'Appointments DB', rect: { x: 270, y: 150, w: 50, h: 16 }, labelW: 110, labelH: 20, primary: false },
      { id: 'c', text: 'Rota service', rect: { x: 200, y: 180, w: 50, h: 16 }, labelW: 90, labelH: 20, primary: false },
    ]
    const obstacles = targets.map((t) => t.rect)
    const placed = placeFloatingLabels(targets, obstacles, bounds)

    for (let i = 0; i < placed.length; i++) {
      for (const obs of obstacles) {
        expect(overlaps(placed[i]!.placed, obs)).toBe(false)
      }
      for (let j = i + 1; j < placed.length; j++) {
        expect(overlaps(placed[i]!.placed, placed[j]!.placed)).toBe(false)
      }
    }
  })

  it('clamps floating labels inside narrow phone bounds', () => {
    const phone = { w: 390, h: 600 }
    const target: FloatingLabelTarget = { id: 'edge', text: 'Long service name here', rect: { x: 2, y: 4, w: 30, h: 12 }, labelW: 160, labelH: 20, primary: true }
    const [placed] = placeFloatingLabels([target], [target.rect], phone)
    expect(placed!.placed.x).toBeGreaterThanOrEqual(6)
    expect(placed!.placed.x + placed!.placed.w).toBeLessThanOrEqual(phone.w - 6)
    expect(placed!.placed.y).toBeGreaterThanOrEqual(6)
  })
})

describe('syncFloatingLabels selection, hover, focus, and obstacle avoidance', () => {
  type FakePill = {
    className: string
    textContent: string
    style: Record<string, string>
    attrs: Map<string, string>
    setAttribute(key: string, value: string): void
    getAttribute(key: string): string | null
  }

  function makeFakeDom(
    nodes: Array<{ id: string; text: string; rect: ScreenRect; hidden: boolean; shown?: boolean; selected?: boolean }>,
    selectedEdgeIds: string[] = [],
  ) {
    const makeEl = (id: string, text: string, rect: ScreenRect, hidden: boolean, shown: boolean, selected: boolean) => {
      const nameEl = { textContent: text, querySelectorAll: () => [] }
      const block = {
        parentElement: null as unknown,
        hasAttribute: (k: string) => (k === 'data-name-hidden' ? hidden : k === 'data-name-shown' ? shown : false),
        querySelector: (s: string) => (s === '.block__name' ? nameEl : null),
      }
      const node = {
        classList: { contains: (cls: string) => cls === 'selected' && selected },
        getAttribute: (k: string) => (k === 'data-id' ? id : null),
        getBoundingClientRect: () => ({ left: rect.x, top: rect.y, width: rect.w, height: rect.h }),
        querySelector: (s: string) => (s === ':scope > .block' ? block : null),
      }
      block.parentElement = node
      return { node, block, id, hidden, shown, selected }
    }

    const selectedEdgeEls = selectedEdgeIds.map((id) => ({ getAttribute: (k: string) => (k === 'data-id' ? id : null) }))
    const items = nodes.map((n) => makeEl(n.id, n.text, n.rect, n.hidden, n.shown === true, n.selected === true))
    const surface = {
      hasAttribute: () => false, // no data-block-focus
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 600 }),
      querySelector: (sel: string) => {
        const match = sel.match(/data-id="([^"]+)"/)
        if (!match) return null
        return items.find((i) => i.id === match[1])?.node ?? null
      },
      querySelectorAll: (sel: string) => {
        if (sel === '.react-flow__node.selected') return items.filter((i) => i.selected).map((i) => i.node)
        if (sel === '.react-flow__node > .block[data-name-shown="true"]') return items.filter((i) => i.shown).map((i) => i.block)
        if (sel === '.react-flow__edge.selected[data-id]') return selectedEdgeEls
        return []
      },
    }

    const children: FakePill[] = []
    const overlay = {
      get childElementCount() { return children.length },
      replaceChildren(frag?: { pills?: FakePill[] }) {
        children.length = 0
        if (frag?.pills) children.push(...frag.pills)
      },
    }

    return { surface, overlay, children }
  }

  it('shows a floating label for a selected hidden block even without block focus, avoids shown blocks, and clears at full zoom', () => {
    const prevDoc = globalThis.document
    const prevStyle = globalThis.getComputedStyle
    const prevCss = globalThis.CSS
    globalThis.getComputedStyle = (() => ({ fontFamily: 'sans-serif' })) as unknown as typeof getComputedStyle
    globalThis.CSS = { escape: (s: string) => s } as typeof CSS
    globalThis.document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') return { getContext: () => null }
        const attrs = new Map<string, string>()
        return {
          className: '',
          textContent: '',
          style: {} as Record<string, string>,
          attrs,
          setAttribute(k: string, v: string) { attrs.set(k, v) },
          getAttribute(k: string) { return attrs.get(k) ?? null },
        }
      },
      createDocumentFragment: () => {
        const pills: FakePill[] = []
        return { pills, appendChild(p: FakePill) { pills.push(p) } }
      },
    } as unknown as Document

    try {
      const { surface, overlay, children } = makeFakeDom([
        { id: 'hiddenSel', text: 'Load balancer', rect: { x: 100, y: 200, w: 60, h: 20 }, hidden: true, selected: true },
        { id: 'shownAbove', text: 'Orders API', rect: { x: 80, y: 168, w: 100, h: 28 }, hidden: false, shown: true },
      ])

      syncFloatingLabels(surface as unknown as HTMLElement, overlay as unknown as HTMLElement, {
        detail: 'low',
        hoveredId: null,
        keyFocusId: null,
      })

      expect(children).toHaveLength(1)
      expect(children[0]!.getAttribute('data-for')).toBe('hiddenSel')
      expect(children[0]!.textContent).toBe('Load balancer')
      expect(children[0]!.className).toContain('is-primary')
      // Placed below because the shown block above occupies y=168..196.
      expect(Number.parseInt(children[0]!.style.top!, 10)).toBeGreaterThanOrEqual(220)

      // Shown blocks do not duplicate themselves as floating pills on hover or focus.
      syncFloatingLabels(surface as unknown as HTMLElement, overlay as unknown as HTMLElement, {
        detail: 'low',
        hoveredId: 'shownAbove',
        keyFocusId: null,
      })
      expect(children.map((p) => p.getAttribute('data-for'))).toEqual(['hiddenSel'])

      // Clears overlay when returning to full zoom.
      syncFloatingLabels(surface as unknown as HTMLElement, overlay as unknown as HTMLElement, {
        detail: 'full',
        hoveredId: 'hiddenSel',
        keyFocusId: 'hiddenSel',
      })
      expect(children).toHaveLength(0)
    } finally {
      globalThis.document = prevDoc
      globalThis.getComputedStyle = prevStyle
      globalThis.CSS = prevCss
    }
  })

  it('labels hidden-name endpoints of a single selected connection at low zoom without labelling unrelated blocks or multiple selected edges', () => {
    const prevDoc = globalThis.document
    const prevStyle = globalThis.getComputedStyle
    const prevCss = globalThis.CSS
    globalThis.getComputedStyle = (() => ({ fontFamily: 'sans-serif' })) as unknown as typeof getComputedStyle
    globalThis.CSS = { escape: (s: string) => s } as typeof CSS
    globalThis.document = {
      createElement: (tag: string) => {
        if (tag === 'canvas') return { getContext: () => null }
        const attrs = new Map<string, string>()
        return {
          className: '',
          textContent: '',
          style: {} as Record<string, string>,
          attrs,
          setAttribute(k: string, v: string) { attrs.set(k, v) },
          getAttribute(k: string) { return attrs.get(k) ?? null },
        }
      },
      createDocumentFragment: () => {
        const pills: FakePill[] = []
        return { pills, appendChild(p: FakePill) { pills.push(p) } }
      },
    } as unknown as Document

    try {
      const nodes = [
        { id: 'svc2', text: 'Notification service', rect: { x: 180, y: 400, w: 89, h: 22 }, hidden: true },
        { id: 'ext1', text: 'Email provider', rect: { x: 290, y: 400, w: 69, h: 22 }, hidden: true },
        { id: 'lb1', text: 'Load balancer', rect: { x: 20, y: 300, w: 69, h: 22 }, hidden: true },
        { id: 'svc1', text: 'Orders API', rect: { x: 120, y: 300, w: 86, h: 22 }, hidden: false, shown: true },
      ]
      const edges = [
        { id: 'e6', source: 'svc2', target: 'ext1' },
        { id: 'e1', source: 'lb1', target: 'svc1' },
      ]

      const single = makeFakeDom(nodes, ['e6'])
      syncFloatingLabels(single.surface as unknown as HTMLElement, single.overlay as unknown as HTMLElement, {
        detail: 'low',
        hoveredId: null,
        keyFocusId: null,
        edges,
      })

      expect(single.children.map((p) => p.getAttribute('data-for'))).toEqual(['svc2', 'ext1'])
      expect(single.children.map((p) => p.textContent)).toEqual(['Notification service', 'Email provider'])
      expect(single.children.every((p) => p.className.includes('is-primary'))).toBe(true)

      const multiple = makeFakeDom(nodes, ['e6', 'e1'])
      syncFloatingLabels(multiple.surface as unknown as HTMLElement, multiple.overlay as unknown as HTMLElement, {
        detail: 'low',
        hoveredId: null,
        keyFocusId: null,
        edges,
      })

      expect(multiple.children).toHaveLength(0)
    } finally {
      globalThis.document = prevDoc
      globalThis.getComputedStyle = prevStyle
      globalThis.CSS = prevCss
    }
  })
})
