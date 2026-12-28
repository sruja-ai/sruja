import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cameraSettled, checkPresent, checkPresentClear, landedZoom } from './smoke-present.mjs'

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
  const state = { ready: false, present: false, opened: false, playing: false, step: 0, zoom: ZOOMS[0], target: ZOOMS[0], hold: 0 }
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
  const scenario = { clientWidth: 188, selectedOptions: [{ text: 'Place an order' }] }
  const style = (el, at) => (at === '::before'
    ? { height: '6px' }
    : el === caption
      ? { rowGap: '4px', paddingTop: '4px', paddingBottom: '4px' }
      : el === scenario
        ? { fontWeight: '600', fontSize: '16px', fontFamily: 'sans-serif', paddingLeft: '8px', paddingRight: '24px' }
        : { transform: `matrix(${state.zoom}, 0, 0, 1, 10, 20)` })
  const countEl = { get textContent() { return count() } }
  const documentEl = {
    get activeElement() { return state.present ? { matches: (selector) => selector === '.present' } : null },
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
        // Space plays or pauses the talk; Enter goes on to the next step.
        if (key === 'Space') state.playing = !state.playing
        if (key === 'Enter') state.step = Math.min(state.step + 1, ZOOMS.length - 1)
        if (key === 'Escape') {
          if (!state.present) throw new Error('Escape put away a talk that was not on show')
          state.present = false
        }
      },
    },
    evaluate: async (read, arg) => read(arg),
    locator: (selector) => ({
      first: () => ({ waitFor: async () => { if (!state.ready) throw new Error('no example is on the canvas') }, boundingBox: async () => ({ x: 100, y: 200, width: 200, height: 60 }) }),
      nth: () => ({ waitFor: async () => { if (!state.ready) throw new Error('no example is on the canvas') } }),
      waitFor: async (wait) => {
        const gone = wait?.state === 'detached'
        if (selector === '.present' ? gone ? state.present : !state.present : !state.ready) throw new Error('not in the waited state')
      },
      isVisible: async () => selector === '.present' && state.present,
      click: async () => { if (selector === '.canvas-play') open() },
      // The landing asks whether the overview stands: this page came up on the drawing, as the walk goes on to say.
      count: async () => (selector.includes('.ovpage') ? 0 : 1),
      getAttribute: async (name) => (name === 'aria-label' ? 'the end of the talk' : null),
      innerText: async () => count(),
      boundingBox: async () => ({ x: 0, y: 10, width: 1440, height: 60 }),
      evaluate: async (read) => read({ '.present__caption': caption, '#present-scenario': scenario }[selector] ?? ticks),
      // The bar's Play button, named Pause while the talk plays.
      getByRole: (_kind, { name }) => ({ count: async () => (name === (state.playing ? 'Pause' : 'Play') ? 1 : 0) }),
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
    createElement: () => ({ getContext: () => ({ measureText: (words) => ({ width: words.length * 8 }) }) }),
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

/**
 * The short-canvas walk's page (#342): a talk of two steps over a service block and a database block under it. The camera is
 * modelled as the app's is where `refits` holds: a step, a resize with the following on, and the following turned back on
 * each bring the lit blocks back above the bar a frame after the change; without it a resize leaves them under it, as a view
 * zoomed by hand does while the following is off. What the walk reads at each look is kept, so the order of its looks is
 * pinned here.
 */
function shortCanvasPage(refits = true) {
  const state = { ready: false, present: false, step: 0, follow: true, clear: true, zoomed: false, dirty: false, log: [], looks: [] }
  const count = () => `${state.step + 1}/2`
  const lit = () => (state.step === 0 ? ['svc'] : ['svc', 'db'])
  // The lit blocks as the walk reads them: what is lit, and whether each stands above the bar with its centre the block.
  const litNodes = () => {
    state.looks.push({ lit: lit(), clear: state.clear, step: state.step })
    return lit().map((id) => ({
      getBoundingClientRect: () => ({ left: 100, top: 100, width: 200, height: 60, bottom: state.clear ? 160 : 450 }),
      contains: (hit) => hit === 'lit',
      getAttribute: () => id,
    }))
  }
  const documentEl = {
    activeElement: null,
    querySelector: (selector) => (selector === '.present__count' ? { get textContent() { return count() } } : selector === '.present' ? { getBoundingClientRect: () => ({ top: 400 }) } : null),
    querySelectorAll: (selector) => (selector === '.react-flow__node.is-lit' ? litNodes() : []),
  }
  const page = {
    setDefaultTimeout: () => {},
    on: () => {},
    close: async () => {},
    addInitScript: async () => {},
    goto: async () => { state.ready = true },
    setViewportSize: async (size) => { state.log.push(`resize ${size.width}x${size.height}`); state.clear = false; state.dirty = true },
    waitForFunction: async (hold, arg) => {
      for (let tries = 0; tries < 5000; tries++) {
        if (await hold(arg)) return
        await new Promise((resolve) => setTimeout(resolve, 1))
      }
      throw new Error('the walk waited on something that never came')
    },
    keyboard: { press: async (key) => { state.log.push(key); if (key === 'f') state.follow = !state.follow } },
    mouse: {
      move: async () => {},
      wheel: async (dx, dy) => { state.log.push(`wheel ${dx},${dy}`); state.clear = false; state.zoomed = true; state.dirty = true },
    },
    evaluate: async (read, arg) => read(arg),
    waitForTimeout: async () => {},
    locator: (selector) => ({
      first: () => ({ waitFor: async () => { if (!state.ready) throw new Error('no diagram is on the canvas') } }),
      // The landing asks whether the overview stands: this page came up on the drawing, so it never does.
      count: async () => 0,
      waitFor: async (wait) => {
        if (selector === '.react-flow__node[data-id="db"]') { if (!state.ready) throw new Error('no diagram is on the canvas'); return }
        if (selector === '.present' && (wait?.state === 'detached' ? state.present : !state.present)) throw new Error('not in the waited state')
      },
      isVisible: async () => selector === '.canvas-play',
      click: async () => { if (selector === '.canvas-play') { state.present = true; state.log.push('play') } },
      innerText: async () => count(),
    }),
    getByRole: (_kind, { name }) => ({
      click: async () => {
        state.log.push(name)
        if (name === 'Next') state.step = Math.min(state.step + 1, 1)
        else if (name === 'Back') state.step = Math.max(state.step - 1, 0)
        else throw new Error(`the walk asked for a button the page does not hold: ${name}`)
        state.clear = false
        state.dirty = true
      },
    }),
  }
  return {
    state, page, document: documentEl,
    style: () => ({ transform: state.zoomed ? 'matrix(1.4, 0, 0, 1, 5, 5)' : 'matrix(1, 0, 0, 1, 10, 20)' }),
    // One flush of the frame queue is one drawn frame: the camera comes back a frame after a change, where it follows.
    advance: () => { if (refits && state.follow && state.dirty) { state.clear = true; state.zoomed = false; state.dirty = false } },
  }
}

const shortBrowserOf = (refits) => ({
  newPage: async () => { const made = shortCanvasPage(refits); madePages.push(made); return made.page },
})

/** The page the short-canvas walk reads: the document of its fake page, with what stands under a point. */
function shortCanvasDocument() {
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame))
  vi.stubGlobal('document', {
    get activeElement() { return current()?.document?.activeElement ?? null },
    querySelector: (selector) => current()?.document?.querySelector(selector) ?? null,
    querySelectorAll: (selector) => current()?.document?.querySelectorAll(selector) ?? [],
    elementFromPoint: () => (current()?.state.clear ? 'lit' : 'bar'),
  })
}

it('the short-canvas walk looks at every lit block at each of its four moments, in order', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  shortCanvasDocument()
  await checkPresentClear(shortBrowserOf(true), 'http://localhost:4173/')
  const { state } = current()
  expect(state.log).toEqual(['play', 'resize 1024x664', 'Next', 'Back', 'f', 'wheel 0,-240', 'f'])
  // Both blocks lit after Next; the service alone on show, after Back, and after the following is turned back on.
  expect(state.looks).toEqual([
    { lit: ['svc'], clear: true, step: 0 },
    { lit: ['svc', 'db'], clear: true, step: 1 },
    { lit: ['svc'], clear: true, step: 0 },
    { lit: ['svc'], clear: true, step: 0 },
  ])
})

it('the short-canvas walk fails at its first look when the camera does not follow the shorter window', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  shortCanvasDocument()
  await expect(checkPresentClear(shortBrowserOf(false), 'http://localhost:4173/')).rejects.toThrow(/the centre of svc is not the block/)
})

it('the settling wait asks for no move: a view that stands still is settled', async () => {
  shortCanvasDocument()
  const made = shortCanvasPage(true)
  madePages.push(made)
  await expect(cameraSettled(made.page, 200)).resolves.toMatch(/^matrix\(/)
})
