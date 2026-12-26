import { describe, expect, it } from 'vitest'
import {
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
  it('scales short block names to at least 11 px on screen when they fit', () => {
    const zoom = 0.24
    const fit = fitNameAtZoom('Patient', 200, 64, zoom, 'block', measure)
    expect(fit.shown).toBe(true)
    if (!fit.shown) return
    expect(fit.fontSizePx * zoom).toBeGreaterThanOrEqual(MIN_SCREEN_NAME_PX)
    expect(fit.fontSizePx * zoom).toBeCloseTo(LOW_ZOOM_BLOCK_PX, 2)
    expect(fit.wrap).toBe(false)
  })

  it('hides block names that cannot fit inside their box at 11 px instead of shrinking them', () => {
    const fit = fitNameAtZoom('Appointments database service', 200, 64, 0.24, 'block', measure)
    expect(fit).toEqual({ shown: false })
  })

  it('hides all 64 px-tall block names when zoom makes 11 px taller than the box', () => {
    const fit = fitNameAtZoom('API', 200, 64, 0.12, 'block', measure)
    expect(fit).toEqual({ shown: false })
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
    const fit = fitNameAtZoom('Patient channels', 280, 274, 0.12, 'group', measure)
    expect(fit).toEqual({ shown: false })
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

  it('shows names that extend past their own box when nothing overlaps', () => {
    const candidates = [
      candidate('a', 1, { x: 20, y: 20, w: 48, h: 16 }, { x: 4, y: 22, w: 80, h: 12 }),
      candidate('b', 1, { x: 160, y: 20, w: 48, h: 16 }, { x: 144, y: 22, w: 80, h: 12 }),
    ]
    expect([...selectVisibleBlockNames(candidates, []).keys()].sort()).toEqual(['a', 'b'])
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
