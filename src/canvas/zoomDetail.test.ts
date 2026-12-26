import { describe, expect, it } from 'vitest'
import {
  fitNameAtZoom,
  LOW_ZOOM_BLOCK_PX,
  MIN_SCREEN_NAME_PX,
  nextZoomDetail,
  ZOOM_DETAIL_ENTER_LOW,
  ZOOM_DETAIL_EXIT_LOW,
  zoomMeasureBucket,
} from './zoomDetail.ts'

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
