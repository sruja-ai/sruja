import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkPresent, landedZoom } from './smoke-present.mjs'

// The walk drives a browser; the unit suite has none. The pages here answer the way the app does under the walk's
// reduced motion: the camera command carries no duration, so each move applies as one jump a frame after the step
// that asked for it. Three cameras are walked: one that lands at once, one that starts eight frames after the
// counter moves — the delayed start a fixed read or a bare frame hold would misread — and one that never settles,
// which must fail bounded. It pins the walk's own choreography, so a change to the walk that skips a step fails
// here instead of only in a browser run.
const ZOOMS = [0.4, 1.25, 1.25]
const madePages = []
const frames = []
let easing

function fakePage(mode = 'instant') {
  const state = { ready: false, present: false, opened: false, step: 0, zoom: ZOOMS[0], target: ZOOMS[0], hold: 0 }
  const count = () => `${Math.min(state.step + 1, ZOOMS.length)}/${ZOOMS.length}`
  const advance = () => {
    if (mode === 'restless') { state.zoom += 0.013; return }
    if (state.hold > 0) { state.hold -= 1; return }
    if (Math.abs(state.target - state.zoom) < 0.001) state.zoom = state.target
    else state.zoom += (state.target - state.zoom) * 0.5
  }
  const box = (left, top, width, height) => ({ left, right: left + width, top, width, height })
  const ticks = {
    getBoundingClientRect: () => box(10, 100, 280, 8),
    clientWidth: 290,
    scrollWidth: 280,
    querySelectorAll: () => [
      { getBoundingClientRect: () => box(10, 100, 80, 8), classList: { contains: () => false } },
      { getBoundingClientRect: () => box(100, 100, 80, 8), classList: { contains: () => false } },
      { getBoundingClientRect: () => box(200, 100, 50, 8), classList: { contains: (name) => name === 'present__tick--end' } },
    ],
  }
  const caption = {
    getBoundingClientRect: () => box(10, 300, 280, 40),
    children: [{ getBoundingClientRect: () => box(0, 0, 280, 16) }, { getBoundingClientRect: () => box(0, 0, 280, 12) }],
  }
  const style = (el, at) => (at === '::before'
    ? { height: '6px' }
    : el === caption
      ? { rowGap: '4px', paddingTop: '4px', paddingBottom: '4px' }
      : { transform: `matrix(${state.zoom}, 0, 0, 1, 10, 20)` })
  const countEl = { get textContent() { return count() } }
  const documentEl = {
    activeElement: null,
    querySelector: (selector) => (selector === '.present__count' ? countEl : null),
  }
  const open = () => { state.present = true; state.opened = true }
  const page = {
    setDefaultTimeout: () => {},
    waitForTimeout: async () => {},
    on: () => {},
    close: async () => {},
    goto: async () => { state.ready = true },
    waitForFunction: async (hold, arg) => {
      for (let tries = 0; tries < 5000; tries++) {
        if (await hold(arg)) return
        await new Promise((resolve) => setTimeout(resolve, 1))
      }
      throw new Error('the walk waited on something that never came')
    },
    keyboard: {
      press: async (key) => {
        if (key === 'Space') state.step = Math.min(state.step + 1, ZOOMS.length - 1)
        if (key === 'Escape') {
          if (!state.present) throw new Error('Escape put away a talk that was not on show')
          state.present = false
        }
      },
    },
    evaluate: async (read, arg) => read(arg),
    locator: (selector) => ({
      first: () => ({ boundingBox: async () => ({ x: 100, y: 200, width: 200, height: 60 }) }),
      nth: () => ({ waitFor: async () => { if (!state.ready) throw new Error('no example is on the canvas') } }),
      waitFor: async (wait) => {
        const gone = wait?.state === 'detached'
        if (selector === '.present' ? gone ? state.present : !state.present : !state.ready) throw new Error('not in the waited state')
      },
      isVisible: async () => selector === '.present' && state.present,
      click: async () => { if (selector === '.canvas-play') open() },
      count: async () => 1,
      getAttribute: async (name) => (name === 'aria-label' ? 'the end of the talk' : null),
      innerText: async () => count(),
      boundingBox: async () => ({ x: 0, y: 10, width: 1440, height: 60 }),
      evaluate: async (read) => read(selector === '.present__caption' ? caption : ticks),
    }),
    getByRole: (kind, { name }) => ({
      isVisible: async () => false,
      getAttribute: async () => 'false',
      click: async () => {
        if ((name === 'Next' || name === 'Back') && !state.present) throw new Error(`a ${name} moved a talk that was not on show`)
        if (name === 'Present a scenario') { open(); state.step = 0; state.target = ZOOMS[0]; state.zoom = ZOOMS[0] }
        else if (name === 'Next') {
          state.step = Math.min(state.step + 1, ZOOMS.length - 1)
          state.target = ZOOMS[state.step]
          if (mode === 'delayed' && state.step === 1) state.hold = 8
        } else if (name === 'Back') {
          state.step = Math.max(state.step - 1, 0)
          state.target = ZOOMS[state.step]
        } else throw new Error(`the walk asked for a button the page does not hold: ${name}`)
      },
    }),
  }
  return { state, page, advance, style, document: documentEl }
}

const current = () => madePages.at(-1)
const browserOf = (mode) => ({
  browserType: () => ({ name: () => 'chromium' }),
  newPage: async () => { const made = fakePage(mode); madePages.push(made); return made.page },
})

beforeEach(() => {
  // One flush of the frame queue is one drawn frame: the camera eases before the walk's frame callbacks run.
  easing = setInterval(() => {
    for (const made of madePages) made.advance()
    const due = [...frames]
    frames.length = 0
    for (const frame of due) frame()
  }, 4)
  vi.stubGlobal('document', {
    get activeElement() { return current()?.document?.activeElement ?? null },
    querySelector: (selector) => current()?.document?.querySelector(selector) ?? null,
  })
  vi.stubGlobal('HTMLElement', class HTMLElement {})
  vi.stubGlobal('DOMMatrix', class { constructor(transform) { this.a = Number(transform.match(/matrix\(([-\d.]+)/)[1]) } })
  vi.stubGlobal('getComputedStyle', (el, at) => current()?.style(el, at))
})

afterEach(() => {
  vi.unstubAllGlobals()
  madePages.length = 0
  frames.length = 0
  clearInterval(easing)
})

it('the talk walk holds together on a desk and on a phone', async () => {
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame))
  await checkPresent(browserOf('instant'), 'http://localhost:4173/')
  expect(madePages).toHaveLength(2)
  for (const { state } of madePages) {
    expect(state.opened).toBe(true)
    expect(state.present).toBe(false)
    expect(state.zoom).toBe(1.25)
  }
})

it('the landing waits out a camera that starts eight frames after the step changed', async () => {
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame))
  await checkPresent(browserOf('delayed'), 'http://localhost:4173/')
  const landed = said.mock.calls.filter(([line]) => /a step is shown at 1\.25/.test(line)).length
  said.mockRestore()
  expect(landed).toBe(2)
})

it('fails bounded when the camera never settles', async () => {
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame))
  const made = fakePage('restless')
  madePages.push(made)
  await expect(landedZoom(made.page, 0.4, 60)).rejects.toThrow(/had not landed within 60ms/)
})

it('fails bounded when the frames stop', async () => {
  vi.stubGlobal('requestAnimationFrame', () => {})
  const made = fakePage('instant')
  madePages.push(made)
  await expect(landedZoom(made.page, 0.4, 40)).rejects.toThrow(/the frames stopped with \d+ms left/)
})
