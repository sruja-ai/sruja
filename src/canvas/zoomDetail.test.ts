import { describe, expect, it } from 'vitest'
import {
  applyLowZoomLabels,
  fitNameAtZoom,
  LOW_ZOOM_BLOCK_PX,
  MIN_SCREEN_NAME_PX,
  nextZoomDetail,
  selectVisibleBlockNames,
  ZOOM_DETAIL_ENTER_LOW,
  ZOOM_DETAIL_EXIT_LOW,
  zoomMeasureBucket,
} from './zoomDetail.ts'
import type { BlockNameCandidate, LabelBox } from './zoomDetail.ts'

// Deterministic fixed-width character estimator for unit tests.
const measure = (text: string, fontSizePx: number) => text.length * fontSizePx * 0.56

describe('zoom detail hysteresis', () => {
  it('enters low detail below the enter threshold and exits only at or above the exit threshold', () => {
    expect(nextZoomDetail('full', 1)).toBe('full')
    expect(nextZoomDetail('full', ZOOM_DETAIL_ENTER_LOW)).toBe('full')
    expect(nextZoomDetail('full', ZOOM_DETAIL_ENTER_LOW - 0.01)).toBe('low')

    // Inside the hysteresis band, keep the current mode to avoid flicker.
    const mid = (ZOOM_DETAIL_ENTER_LOW + ZOOM_DETAIL_EXIT_LOW) / 2
    expect(nextZoomDetail('full', mid)).toBe('full')
    expect(nextZoomDetail('low', mid)).toBe('low')

    expect(nextZoomDetail('low', ZOOM_DETAIL_EXIT_LOW - 0.01)).toBe('low')
    expect(nextZoomDetail('low', ZOOM_DETAIL_EXIT_LOW)).toBe('full')
  })

  it('quantizes zoom into stable buckets for gesture measurement', () => {
    expect(zoomMeasureBucket(0.24)).toBe(zoomMeasureBucket(0.244))
    expect(zoomMeasureBucket(0.24)).not.toBe(zoomMeasureBucket(0.28))
  })
})

describe('low-zoom name fitting', () => {
  it('scales short block names to at least 11 px on screen when they fit inside their box', () => {
    const zoom = 0.34
    const fit = fitNameAtZoom('Orders', 200, 64, zoom, 'block', measure)
    expect(fit.shown).toBe(true)
    if (!fit.shown) return
    expect(fit.fontSizePx * zoom).toBeGreaterThanOrEqual(MIN_SCREEN_NAME_PX)
    expect(fit.fontSizePx * zoom).toBeCloseTo(LOW_ZOOM_BLOCK_PX, 2)
    expect(fit.wrap).toBe(false)
  })

  it('hides block names that cannot fit inside their box at 11 px instead of shrinking or overflowing', () => {
    expect(fitNameAtZoom('Appointments database service', 200, 64, 0.34, 'block', measure)).toEqual({ shown: false })
    expect(fitNameAtZoom('Load balancer', 200, 64, 0.34, 'block', measure)).toEqual({ shown: false })
    expect(fitNameAtZoom('API', 200, 64, 0.2, 'block', measure)).toEqual({ shown: false })
    expect(fitNameAtZoom('API', 200, 64, 0.12, 'block', measure)).toEqual({ shown: false })
  })

  it('enlarges group names and wraps them onto two lines where space allows', () => {
    const large = fitNameAtZoom('Booking core', 700, 924, 0.24, 'group', measure)
    expect(large.shown).toBe(true)
    if (!large.shown) return
    expect(large.fontSizePx * 0.24).toBeGreaterThanOrEqual(13)
    expect(large.wrap).toBe(false)

    const tallNarrow = fitNameAtZoom('Patient channels', 280, 274, 0.24, 'group', measure)
    expect(tallNarrow.shown).toBe(true)
    if (!tallNarrow.shown) return
    expect(tallNarrow.fontSizePx * 0.24).toBeGreaterThanOrEqual(MIN_SCREEN_NAME_PX)
    expect(tallNarrow.wrap).toBe(true)
  })

  it('hides group names that do not fit even wrapped at 11 px', () => {
    expect(fitNameAtZoom('Patient channels', 280, 274, 0.12, 'group', measure)).toEqual({ shown: false })
  })

  it('handles empty names and invalid zoom safely', () => {
    expect(fitNameAtZoom('   ', 200, 64, 0.24, 'block', measure)).toEqual({ shown: false })
    expect(fitNameAtZoom('API', 200, 64, 0, 'block', measure)).toEqual({ shown: false })
    expect(fitNameAtZoom('API', 200, 64, Number.NaN, 'block', measure)).toEqual({ shown: false })
  })
})

describe('overlap-based low-zoom block name selection', () => {
  const candidate = (id: string, connections: number, box: LabelBox, label: LabelBox): BlockNameCandidate => ({
    id,
    connections,
    box,
    label,
  })

  it('hides names marked as not fitting inside their own box even when nothing overlaps', () => {
    const candidates: BlockNameCandidate[] = [
      { ...candidate('a', 1, { x: 20, y: 20, w: 48, h: 16 }, { x: 4, y: 22, w: 80, h: 12 }), fitsInBox: false },
      { ...candidate('b', 1, { x: 160, y: 20, w: 48, h: 16 }, { x: 164, y: 22, w: 40, h: 12 }), fitsInBox: true },
    ]
    expect([...selectVisibleBlockNames(candidates, []).keys()]).toEqual(['b'])
  })

  it('keeps the block with more connections when two names compete', () => {
    const candidates = [
      candidate('alpha', 2, { x: 20, y: 20, w: 48, h: 16 }, { x: 10, y: 22, w: 72, h: 12 }),
      candidate('hub', 6, { x: 100, y: 20, w: 48, h: 16 }, { x: 76, y: 22, w: 96, h: 12 }),
    ]
    expect([...selectVisibleBlockNames(candidates, []).keys()]).toEqual(['hub'])
  })

  it('breaks ties by id so selection is deterministic regardless of input order', () => {
    const first = candidate('svcA', 3, { x: 20, y: 20, w: 48, h: 16 }, { x: 10, y: 22, w: 72, h: 12 })
    const second = candidate('svcB', 3, { x: 100, y: 20, w: 48, h: 16 }, { x: 76, y: 22, w: 96, h: 12 })
    expect([...selectVisibleBlockNames([first, second], []).keys()]).toEqual(['svcA'])
    expect([...selectVisibleBlockNames([second, first], []).keys()]).toEqual(['svcA'])
  })

  it('hides a name that would overlap a group title', () => {
    const groupTitle: LabelBox = { x: 10, y: 4, w: 90, h: 16 }
    const candidates = [
      candidate('near', 4, { x: 20, y: 24, w: 48, h: 16 }, { x: 12, y: 18, w: 68, h: 12 }),
      candidate('far', 1, { x: 200, y: 80, w: 48, h: 16 }, { x: 192, y: 82, w: 64, h: 12 }),
    ]
    expect([...selectVisibleBlockNames(candidates, [groupTitle]).keys()]).toEqual(['far'])
  })

  it('hides a name that would overlap a blocker badge', () => {
    const badge: LabelBox = { x: 64, y: 18, w: 18, h: 18 }
    const candidates = [
      candidate('blocked', 5, { x: 20, y: 20, w: 48, h: 16 }, { x: 8, y: 22, w: 72, h: 12 }),
      candidate('clear', 1, { x: 160, y: 80, w: 48, h: 16 }, { x: 148, y: 82, w: 72, h: 12 }),
    ]
    expect([...selectVisibleBlockNames(candidates, [badge]).keys()]).toEqual(['clear'])
  })

  it('always places a name that fits inside its own box first without extra gap around adjacent badges', () => {
    const badgeBelow: LabelBox = { x: 40, y: 36, w: 10, h: 10 }
    const inBox: BlockNameCandidate = {
      id: 'apiGateway',
      connections: 1,
      fitsInBox: true,
      box: { x: 10, y: 17, w: 66, h: 19 },
      label: { x: 12, y: 20, w: 62, h: 14 },
    }
    const wider: BlockNameCandidate = {
      id: 'neighbour',
      connections: 8,
      box: { x: 90, y: 17, w: 48, h: 19 },
      label: { x: 50, y: 20, w: 120, h: 14 },
    }
    expect([...selectVisibleBlockNames([wider, inBox], [badgeBelow], 4).keys()]).toEqual(['apiGateway'])
  })

  it('falls back to two lines when a single line overlaps another box or obstacle', () => {
    const adjacent: LabelBox = { x: 100, y: 18, w: 48, h: 16 }
    const wrapping: BlockNameCandidate = {
      id: 'notifySvc',
      connections: 2,
      box: { x: 20, y: 18, w: 66, h: 16 },
      label: { x: 2, y: 20, w: 106, h: 13 },
      wrappedLabel: { x: 24, y: 12, w: 58, h: 28 },
    }
    const placed = selectVisibleBlockNames([wrapping], [], 4, [
      { id: 'notifySvc', box: wrapping.box },
      { id: 'smsGateway', box: adjacent },
    ])
    expect(placed.get('notifySvc')).toEqual({ wrap: true })
  })
})

describe('applyLowZoomLabels DOM updates', () => {
  type FakeRect = { left: number; top: number; width: number; height: number }

  function makeElement(
    { attrs = {}, rect = { left: 0, top: 0, width: 0, height: 0 }, style = {}, text = '' }: {
      attrs?: Record<string, string>
      rect?: FakeRect
      style?: Record<string, string>
      text?: string
    } = {},
  ) {
    const attrMap = new Map(Object.entries(attrs))
    const styleMap = new Map(Object.entries(style))
    return {
      textContent: text,
      parentElement: null as unknown,
      style: {
        get width() { return styleMap.get('width') ?? '' },
        get height() { return styleMap.get('height') ?? '' },
        setProperty(key: string, value: string) { styleMap.set(key, value) },
        removeProperty(key: string) { styleMap.delete(key) },
        getPropertyValue(key: string) { return styleMap.get(key) ?? '' },
      },
      getAttribute(key: string) { return attrMap.get(key) ?? null },
      setAttribute(key: string, value: string) { attrMap.set(key, value) },
      removeAttribute(key: string) { attrMap.delete(key) },
      getBoundingClientRect() { return rect },
      querySelector(_selector: string) { return null as unknown },
      querySelectorAll(_selector: string) { return [] as unknown[] },
    }
  }

  function makeBlock(id: string, name: string, width: number, height: number, zoom: number, x: number, y: number) {
    const wrapper = makeElement({
      attrs: { 'data-id': id },
      rect: { left: x, top: y, width: width * zoom, height: height * zoom },
      style: { width: `${width}px`, height: `${height}px` },
    })
    const nameEl = makeElement({ text: name })
    const block = makeElement()
    block.parentElement = wrapper
    block.querySelector = (selector: string) => (selector === '.block__name' ? nameEl : null)
    return block
  }

  it('applies --low-zoom-font only to fitting names, hides overflowing ones, and clears all low-zoom styles on exit', () => {
    const zoom = 0.34
    const shortBlock = makeBlock('short', 'API', 200, 64, zoom, 100, 100)
    const longBlock = makeBlock('long', 'Appointments database service', 200, 64, zoom, 300, 100)
    const wrappedBlock = makeBlock('wrap', 'Merchant store', 200, 112, zoom, 500, 100)
    const blocks = [shortBlock, longBlock, wrappedBlock]
    const groupWrapper = makeElement({
      attrs: { 'data-id': 'grp' },
      rect: { left: 40, top: 40, width: 700 * zoom, height: 400 * zoom },
      style: { width: '700px', height: '400px' },
    })
    const groupName = makeElement({ text: 'Booking core' })
    const group = makeElement()
    group.parentElement = groupWrapper
    group.querySelector = (selector: string) => (selector === '.group__name' ? groupName : null)
    const tightGroupWrapper = makeElement({
      attrs: { 'data-id': 'tight-grp' },
      rect: { left: 40, top: 200, width: 144 * 0.25, height: 120 * 0.25 },
      style: { width: '144px', height: '120px' },
    })
    const tightGroupName = makeElement({ text: 'ABCDEFGHIJKLMNOPQRST' })
    const tightGroup = makeElement()
    tightGroup.parentElement = tightGroupWrapper
    tightGroup.querySelector = (selector: string) => (selector === '.group__name' ? tightGroupName : null)
    const groups = [group, tightGroup]

    const surface = makeElement({ rect: { left: 0, top: 0, width: 1440, height: 900 } })
    surface.querySelectorAll = (selector: string) => {
      if (selector === '.react-flow__node[data-id] > .block') return blocks
      if (selector === '.react-flow__node[data-id] > .group') return groups
      return []
    }

    const prevComputedStyle = globalThis.getComputedStyle
    globalThis.getComputedStyle = (() => ({ fontFamily: 'sans-serif' })) as unknown as typeof getComputedStyle
    try {
      applyLowZoomLabels(surface as unknown as HTMLElement, 'low', zoom)

      expect(shortBlock.getAttribute('data-name-shown')).toBe('true')
      expect(shortBlock.getAttribute('data-name-hidden')).toBeNull()
      expect(shortBlock.getAttribute('data-name-wrap')).toBeNull()
      expect(Number.parseFloat(shortBlock.style.getPropertyValue('--low-zoom-font')) * zoom).toBeGreaterThanOrEqual(MIN_SCREEN_NAME_PX)

      expect(longBlock.getAttribute('data-name-hidden')).toBe('true')
      expect(longBlock.getAttribute('data-name-shown')).toBeNull()
      expect(longBlock.style.getPropertyValue('--low-zoom-font')).toBe('')

      expect(wrappedBlock.getAttribute('data-name-shown')).toBe('true')
      expect(wrappedBlock.getAttribute('data-name-wrap')).toBe('true')
      expect(Number.parseFloat(wrappedBlock.style.getPropertyValue('--low-zoom-font')) * zoom).toBeGreaterThanOrEqual(MIN_SCREEN_NAME_PX)
      expect(Number.parseInt(wrappedBlock.style.getPropertyValue('--low-zoom-wrap-w'), 10)).toBeLessThanOrEqual(190)

      expect(group.getAttribute('data-name-shown')).toBe('true')
      expect(group.getAttribute('data-name-hidden')).toBeNull()
      expect(Number.parseFloat(group.style.getPropertyValue('--low-zoom-font')) * zoom).toBeGreaterThanOrEqual(MIN_SCREEN_NAME_PX)

      // At 20% zoom, 64 px-tall blocks cannot fit 11 px text without overflowing, so all hide.
      applyLowZoomLabels(surface as unknown as HTMLElement, 'low', 0.2)
      expect(shortBlock.getAttribute('data-name-hidden')).toBe('true')
      expect(shortBlock.getAttribute('data-name-shown')).toBeNull()
      expect(shortBlock.style.getPropertyValue('--low-zoom-font')).toBe('')
      expect(tightGroup.getAttribute('data-name-hidden')).toBe('true')
      expect(tightGroup.getAttribute('data-name-shown')).toBeNull()
      expect(tightGroup.style.getPropertyValue('--low-zoom-font')).toBe('')

      applyLowZoomLabels(surface as unknown as HTMLElement, 'full', 1)
      for (const el of [...blocks, ...groups]) {
        expect(el.getAttribute('data-name-hidden')).toBeNull()
        expect(el.getAttribute('data-name-shown')).toBeNull()
        expect(el.getAttribute('data-name-wrap')).toBeNull()
        expect(el.style.getPropertyValue('--low-zoom-font')).toBe('')
        expect(el.style.getPropertyValue('--low-zoom-wrap-w')).toBe('')
      }
    } finally {
      globalThis.getComputedStyle = prevComputedStyle
    }
  })
})
