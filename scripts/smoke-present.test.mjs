import { afterEach, expect, it, vi } from 'vitest'
import { checkPresent } from './smoke-present.mjs'

// The walk drives a browser; the unit suite has none. The page here answers the way the app does: the talk opens
// with three steps, the marks, the caption and the lit block measure as the walk expects, and the camera eases
// towards each step's zoom a frame at a time — one step keeps the camera where it was, the case a fixed delay
// cannot tell from a move. It pins the walk's own choreography, so a change to the walk that skips a step fails
// here instead of only in a browser run.
const ZOOMS = [0.4, 1.25, 1.25]
const madePages = []
const frames = []
let easing

function fakePage() {
  const state = { ready: false, present: false, step: 0, zoom: ZOOMS[0], target: ZOOMS[0] }
  const count = () => `${Math.min(state.step + 1, ZOOMS.length)}/${ZOOMS.length}`
  const advance = () => {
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
        if (key === 'Escape') state.present = false
      },
    },
    evaluate: async (read) => read(),
    locator: (selector) => ({
      first: () => ({ boundingBox: async () => ({ x: 100, y: 200, width: 200, height: 60 }) }),
      nth: () => ({ waitFor: async () => { if (!state.ready) throw new Error('no example is on the canvas') } }),
      waitFor: async (wait) => { if (wait?.state === 'detached' ? state.present : !state.ready) throw new Error('not in the waited state') },
      isVisible: async () => selector === '.present' && state.present,
      click: async () => { if (selector === '.canvas-play') state.present = true },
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
        if (name === 'Present a scenario') { state.present = true; state.step = 0; state.target = ZOOMS[0]; state.zoom = ZOOMS[0] }
        else if (name === 'Next') { state.step = Math.min(state.step + 1, ZOOMS.length - 1); state.target = ZOOMS[state.step] }
        else if (name === 'Back') { state.step = Math.max(state.step - 1, 0); state.target = ZOOMS[state.step] }
        else throw new Error(`the walk asked for a button the page does not hold: ${name}`)
      },
    }),
  }
  return { state, page, advance, style, document: documentEl }
}

const current = () => madePages.at(-1)

// One flush of the frame queue is one drawn frame: the camera eases before the walk's frame callbacks run.
it('the talk walk holds together on a desk and on a phone', async () => {
  easing = setInterval(() => {
    for (const made of madePages) made.advance()
    const due = [...frames]
    frames.length = 0
    for (const frame of due) frame()
  }, 4)
  vi.stubGlobal('document', {
    get activeElement() { return current()?.document.activeElement ?? null },
    querySelector: (selector) => current()?.document.querySelector(selector) ?? null,
  })
  vi.stubGlobal('HTMLElement', class HTMLElement {})
  vi.stubGlobal('DOMMatrix', class { constructor(transform) { this.a = Number(transform.match(/matrix\(([-\d.]+)/)[1]) } })
  vi.stubGlobal('getComputedStyle', (el, at) => current().style(el, at))
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame))
  const browser = {
    browserType: () => ({ name: () => 'chromium' }),
    newPage: async () => { const made = fakePage(); madePages.push(made); return made.page },
  }
  await checkPresent(browser, 'http://localhost:4173/')
  expect(madePages).toHaveLength(2)
  for (const { state } of madePages) {
    expect(state.present).toBe(false)
    expect(state.zoom).toBe(1.25)
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  madePages.length = 0
  frames.length = 0
  if (easing) clearInterval(easing)
})
