import { describe, expect, it, vi } from 'vitest'
import { markChromeOverContent, pageRectsOverlap, STANDING_CONTROLS, underDrawing } from './chromeOverContent.ts'

// Read at build time, so this test needs nothing from the file system.
const [present] = Object.values(import.meta.glob<string>('./present.css', { eager: true, query: '?raw', import: 'default' }))
const [add] = Object.values(import.meta.glob<string>('./canvas-add.css', { eager: true, query: '?raw', import: 'default' }))

const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

describe('a control standing over the canvas', () => {
  it('is over the drawing when any block, note or group name on show lies under any part of it', () => {
    const pill = rect(740, 72, 960, 112)
    expect(underDrawing(pill, [rect(1000, 60, 1200, 130)])).toBe(false)
    // A block 23 px into it from below, as Monitoring is after a wheel to 60 per cent; and one only touching its edge.
    expect(underDrawing(pill, [rect(800, 89, 1000, 130)])).toBe(true)
    expect(underDrawing(pill, [rect(800, 112, 1000, 130)])).toBe(false)
    // A group's name 40 by 16 under it, as the raw zone's is on a phone at 100 per cent.
    expect(underDrawing(pill, [rect(700, 96, 780, 112)])).toBe(true)
  })

  it('says so of rectangles that share a point, and not of those that only touch', () => {
    expect(pageRectsOverlap(rect(0, 0, 10, 10), rect(9, 9, 20, 20))).toBe(true)
    expect(pageRectsOverlap(rect(0, 0, 10, 10), rect(10, 0, 20, 10))).toBe(false)
    expect(pageRectsOverlap(rect(0, 0, 10, 10), rect(0, 10, 10, 20))).toBe(false)
  })

  it('is marked over the drawing from what the page shows, and unmarked where the drawing is clear', () => {
    // The Add button at the top left, the way into a talk at the top centre, as on a desk.
    const control = (box: ReturnType<typeof rect>) => ({ box, classList: { toggle: vi.fn() }, getBoundingClientRect: () => box })
    const add = control(rect(280, 72, 355, 112))
    const play = control(rect(743, 72, 961, 112))
    // A block under the Add button, 18 px into it from below; a group whose name is on show under the pill; a group whose
    // name is hidden, also under the pill, which does not count; and a block clear of both.
    const node = (box: ReturnType<typeof rect>, kind: 'block' | 'shown' | 'hidden' | 'clear') => ({
      box,
      querySelector: (selector: string) =>
        selector.startsWith(':scope > .group')
          ? kind === 'shown' ? { getBoundingClientRect: () => box } : null
          : kind === 'block' || kind === 'clear' ? {} : null,
      getBoundingClientRect: () => box,
    })
    const surface = {
      querySelectorAll: (selector: string) =>
        selector === '.react-flow__node[data-id]'
          ? [node(rect(340, 94, 604, 200), 'block'), node(rect(760, 96, 860, 112), 'shown'), node(rect(900, 96, 940, 112), 'hidden'), node(rect(1200, 300, 1400, 400), 'clear')]
          : selector === STANDING_CONTROLS ? [add, play] : [],
    }
    markChromeOverContent(surface as unknown as HTMLElement)

    expect(add.classList.toggle).toHaveBeenCalledExactlyOnceWith('is-over-content', true)
    expect(play.classList.toggle).toHaveBeenCalledExactlyOnceWith('is-over-content', true)

    // With the drawing moved clear, both come back.
    const clear = { querySelectorAll: (selector: string) => (selector === '.react-flow__node[data-id]' ? [node(rect(1200, 300, 1400, 400), 'clear')] : selector === STANDING_CONTROLS ? [add, play] : []) }
    markChromeOverContent(clear as unknown as HTMLElement)
    expect(add.classList.toggle).toHaveBeenLastCalledWith('is-over-content', false)
    expect(play.classList.toggle).toHaveBeenLastCalledWith('is-over-content', false)
  })
})

describe('standing back over the drawing (style pin)', () => {
  it('is a transparency that lets the drawing read, and gives way to the pointer, the keyboard, and an open palette', () => {
    expect(present).toMatch(/\.canvas-play\.is-over-content \{[^}]*opacity: 0\.4;/)
    expect(present).toMatch(/\.canvas-play\.is-over-content:is\(:hover, :focus-visible\) \{[^}]*opacity: 1;/)
    expect(add).toMatch(/\.canvas-add\.is-over-content:not\(\.is-open\) \{[^}]*opacity: 0\.4;/)
    expect(add).toMatch(/\.canvas-add\.is-over-content:is\(:hover, :focus-visible, \.is-open\) \{[^}]*opacity: 1;/)
  })
})
