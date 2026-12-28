import { afterEach, describe, expect, it, vi } from 'vitest'
import { useUi } from '../state/ui.ts'
import { shiftToShow, withFootRoom } from './focus.ts'
import { standAtTheSide, standOf } from './overlays.ts'
import { headRoom, roomAtTheFoot, roomAtTheSide, roomForWindow, roomTrimmedTo } from './fitPadding.ts'

describe('room at the foot of the canvas', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useUi.setState({ presenting: null })
  })

  it('is as high as the tallest thing standing there, with a gap above it', () => {
    // A canvas 822 tall, with the small map's top 696 down it, and the legend's 760.
    expect(standOf(822, { x: 733, y: 696, w: 152, h: 104 })).toBe(138)
    expect(standOf(822, { x: 72, y: 760, w: 300, h: 50 })).toBe(74)
  })

  it('is nothing while nothing stands there, or while what stands there takes no room', () => {
    expect(standOf(822, null)).toBe(0)
    expect(standOf(822, { x: 733, y: 696, w: 0, h: 0 })).toBe(0)
  })

  it('widens the room along the bottom of a fit to what stands there, and leaves every other side as given', () => {
    expect(roomAtTheFoot(80, 138)).toEqual({ top: 80, right: 80, bottom: 138, left: 80 })
    expect(roomAtTheFoot({ top: 64, right: 80, bottom: 60, left: 80 }, 138)).toEqual({ top: 64, right: 80, bottom: 138, left: 80 })
  })

  it('leaves the room as given while nothing stands at the foot, or while more is left already', () => {
    expect(roomAtTheFoot(80, 0)).toBe(80)
    expect(roomAtTheFoot(80, 60)).toBe(80)
    expect(roomAtTheFoot({ top: 64, right: 80, bottom: 260, left: 80 }, 138)).toEqual({ top: 64, right: 80, bottom: 260, left: 80 })
    expect(roomAtTheFoot(undefined, 138)).toBeUndefined()
  })

  it('trims the side margins on a phone-sized window so the diagram is not shrunk to a postage stamp', () => {
    expect(roomForWindow(80, false)).toBe(80)
    expect(roomForWindow(80, true)).toEqual({ top: 56, right: 16, bottom: 24, left: 16 })
    // What stands at the foot of the canvas is still given room above it.
    expect(roomAtTheFoot(roomForWindow(80, true), 74)).toEqual({ top: 56, right: 16, bottom: 74, left: 16 })
  })

  it('trims each side of a room given side by side, as a presentation asks for', () => {
    // The view of one step leaves 160 at each side and 260 under it for the caption bar: most of a phone's width.
    expect(roomForWindow({ top: 80, right: 160, bottom: 260, left: 160 }, true)).toEqual({ top: 56, right: 16, bottom: 24, left: 16 })
    // A window with room for the desk's margins keeps them.
    expect(roomForWindow({ top: 80, right: 160, bottom: 260, left: 160 }, false)).toEqual({ top: 80, right: 160, bottom: 260, left: 160 })
    // A side already inside the phone's margin is left at the size it was given.
    expect(roomForWindow({ top: 8, right: 8, bottom: 8, left: 8 }, true)).toEqual({ top: 8, right: 8, bottom: 8, left: 8 })
  })

  it('takes in the buttons for the zoom, which stand at the foot of the canvas whenever it is drawn on', () => {
    // A phone-sized canvas 320 by 625, with the buttons 140 tall from 473 down it. The phone's trimmed margin of 24
    // along the bottom left the drawing behind them; the room now reaches as far up as they do, gap above and all.
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' }) })
    vi.stubGlobal('document', {
      querySelector: (selector: string) =>
        selector === '.canvas'
          ? {
              clientWidth: 320,
              clientHeight: 625,
              getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 625 }),
              querySelector: (within: string) => (within === '.react-flow__controls' ? { getBoundingClientRect: () => ({ left: 8, top: 473, width: 52, height: 140 }) } : null),
            }
          : null,
    })
    expect(withFootRoom(80)).toEqual({ top: 56, right: 16, bottom: 164, left: 16 })
  })

  it('takes in the bar of a presentation, which stands at the foot of the window over the canvas', () => {
    // The same phone-sized canvas, with the caption bar from 350 down it: 287 up from the foot, above the buttons.
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' }) })
    vi.stubGlobal('document', {
      querySelector: (selector: string) => {
        if (selector === '.canvas') {
          return {
            clientWidth: 320,
            clientHeight: 625,
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 625 }),
            querySelector: () => null,
          }
        }
        if (selector === '.present') return { getBoundingClientRect: () => ({ left: 24, top: 350, width: 342, height: 275 }) }
        return null
      },
    })
    // The bar stands only while a talk is on.
    expect(withFootRoom(80)).toEqual({ top: 56, right: 16, bottom: 24, left: 16 })
    useUi.setState({ presenting: { flowId: 'demo', index: 0, away: null } })
    try {
      expect(withFootRoom(80)).toEqual({ top: 56, right: 16, bottom: 287, left: 16 })
    } finally {
      useUi.setState({ presenting: null })
    }
  })
})

describe('room at the side of the canvas', () => {
  // A window 751 across floats the review panel over the right of the canvas: 288 of it, from 463 in.
  const panel = { x: 463, y: 0, w: 288, h: 715 }

  it('is as wide as the panel floating there, with a gap inside it', () => {
    expect(standAtTheSide(751, panel)).toBe(300)
  })

  it('is nothing while nothing floats there, or while what floats there takes no room', () => {
    expect(standAtTheSide(751, null)).toBe(0)
    expect(standAtTheSide(751, { x: 463, y: 0, w: 0, h: 0 })).toBe(0)
  })

  it('widens the room along the right of a fit to what floats there, and leaves every other side as given', () => {
    expect(roomAtTheSide(80, 300)).toEqual({ top: 80, right: 300, bottom: 80, left: 80 })
    expect(roomAtTheSide({ top: 64, right: 80, bottom: 260, left: 80 }, 300)).toEqual({ top: 64, right: 300, bottom: 260, left: 80 })
    // More room than that left already is left as it is, and nothing said of nothing there.
    expect(roomAtTheSide({ top: 64, right: 400, bottom: 260, left: 80 }, 300)).toEqual({ top: 64, right: 400, bottom: 260, left: 80 })
    expect(roomAtTheSide(80, 0)).toBe(80)
    expect(roomAtTheSide(undefined, 300)).toBeUndefined()
  })

  it('holds a pan inside the part of the canvas the floating panel leaves on show', () => {
    // The same canvas and block as above, with the panel's room taken off the width a pan keeps to:
    // a block past 751 - 300 - 80 = 371 is brought back in from there, not from the covered edge.
    expect(shiftToShow({ x: 500, y: 300, w: 200, h: 64 }, { w: 751 - 300, h: 715 }, 80)).toEqual({ x: -329, y: 0 })
  })
})

describe('the room at the head of the canvas', () => {
  it('is the one number a fit asks for on every side, or the top of the sides it asks for one by one', () => {
    expect(headRoom(80)).toBe(80)
    expect(headRoom({ top: 56, right: 16, bottom: 164, left: 16 })).toBe(56)
    expect(headRoom({ top: '64px', right: 80, bottom: 260, left: 80 })).toBe(64)
    expect(headRoom(undefined)).toBe(0)
  })
})

describe('the room trimmed to the canvas', () => {
  it('is given back as it was where it takes less of the canvas than it can spare', () => {
    expect(roomTrimmedTo(80, { w: 900, h: 722 })).toBe(80)
    expect(roomTrimmedTo({ top: 56, right: 16, bottom: 164, left: 16 }, { w: 320, h: 625 })).toEqual({ top: 56, right: 16, bottom: 164, left: 16 })
    expect(roomTrimmedTo(undefined, { w: 320, h: 625 })).toBeUndefined()
  })

  it('gives way, both sides together, where it would take more than three quarters of the canvas', () => {
    // A short landscape canvas 240 tall with 56 at the top and 184 at the foot: 240 of the 240 would be room, and
    // none of it diagram. Both sides give way together, so the last quarter of the canvas is the diagram's.
    expect(roomTrimmedTo({ top: 56, right: 16, bottom: 184, left: 16 }, { w: 560, h: 240 })).toEqual({ top: 42, right: 16, bottom: 138, left: 16 })
    // A number as the room trims along the short side of the canvas and keeps the room it has across.
    expect(roomTrimmedTo(80, { w: 900, h: 90 })).toEqual({ top: 33.75, right: 80, bottom: 33.75, left: 80 })
  })
})
