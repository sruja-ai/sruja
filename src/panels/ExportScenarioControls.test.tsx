import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsxDEV } from 'react/jsx-dev-runtime'
// The mock of react is built on the panel's slots, so this import stands before the panel's own.
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { exportScenarioSvg } from '../io/exportScenario.ts'
import type { Flow, Step } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { scenarioModel } from '../testing/scenarioFixture.ts'
import { ExportScenarioControls } from './ExportScenarioControls.tsx'
import type { ExportScenarioControlsProps } from './ExportScenarioControls.tsx'

// The file goes to the browser's downloads, which nothing here has. What is asked of the download is what is followed.
vi.mock('../io/exportScenario.ts', () => ({
  exportScenarioSvg: vi.fn(),
}))

// The controls are drawn the way a server draws them, with the state and effects of the panel kept between draws.
vi.mock('react/jsx-dev-runtime', { spy: true })

const panel = panelTest(() => renderToStaticMarkup(<ExportScenarioControls {...props} />))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
}))

/** The ordering diagram and its outage scenario, the one the export is held to. */
const orders = scenarioModel()

/** A caption long enough that its step holds the full six seconds the talk allows a step. */
const LONG_CAPTION =
  'Orders DB takes no writes while it is down, so every order that arrives during the outage waits on the queue instead of being written, and the team watches the backlog grow until the database comes back and takes over.'

/** The preview the controls handed to the sheet, taken back out of its data address. Nothing when it is taken back. */
let shown: string | null | undefined

/** The download the controls handed to the sheet's button, or nothing while it is closed. */
let handed: { download: () => Promise<void> } | null

/** Holds back or takes away the emitter module the way a slow or broken connection would, and gives it back after the test. */
const withoutEmitter = (mode: 'held' | 'gone') => {
  vi.resetModules()
  vi.doMock('../io/scenarioSvg.ts', () => (mode === 'held' ? new Promise<never>(() => {}) : Promise.reject(new Error('The connection was lost.'))))
  return () => {
    vi.doUnmock('../io/scenarioSvg.ts')
    vi.resetModules()
  }
}

/** The props the sheet hands the controls for the ordering diagram; a test that drives a control changes them here. */
const props: ExportScenarioControlsProps = {
  model: orders.model,
  homeId: orders.homeId,
  packs: [core],
  playable: [orders.flow],
  scenario: 0,
  onScenarioChange: (next) => {
    props.scenario = next
  },
  scenarioLook: 'auto',
  onScenarioLookChange: (next) => {
    props.scenarioLook = next
  },
  scale: 2,
  legend: true,
  name: 'Orders system',
  onPreview: (url) => {
    shown = url
  },
  onDownloadChange: (download) => {
    handed = download
  },
}

/** The drawing of the handed-back preview, taken back out of its data address. */
const previewSvgOf = () => decodeURIComponent(shown ?? '')

/** Chooses a value on one of the selects, the way a press on it would. */
const choose = (id: string, value: string) => {
  const control = vi.mocked(jsxDEV).mock.calls.map(([, own]) => own as { id?: string; onChange?: (event: { target: { value: string } }) => void }).find(({ id: own }) => own === id)
  if (!control?.onChange) throw new Error(`Missing the ${id} select`)
  control.onChange({ target: { value } })
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  shown = undefined
  handed = null
  props.model = orders.model
  props.playable = [orders.flow]
  props.scenario = 0
  props.scenarioLook = 'auto'
  props.scale = 2
  // The controls ask the browser two things a server cannot answer: nothing directly, but the picture reads the
  // theme's colours of it, and the reader's wish for less motion. A browser is stood in that answers neither, and
  // takes no notice when the wish changes.
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) })
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    activeElement: null,
    createElement: () => ({ style: {}, dataset: {}, remove: () => undefined }),
    body: { append: () => undefined },
  }))
  vi.stubGlobal('HTMLElement', class extends EventTarget {})
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
  vi.mocked(exportScenarioSvg).mockReset()
})

describe('the scenario controls of the export sheet', () => {
  it('shows the scenario, the looks without a clear background, the notes and a preview that plays', async () => {
    const chosen = await vi.waitFor(() => {
      const html = panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
      return html
    })
    expect(chosen).toContain('>Scenario</span>')
    expect(chosen).toContain('Place an order')
    expect(chosen).toContain('>Light</option>')
    expect(chosen).toContain('>Dark</option>')
    expect(chosen).toContain('>Auto</option>')
    expect(chosen).not.toContain('Transparent')
    // Two parts of its steps play in another diagram, and the controls say so before anything is saved.
    expect(chosen).toContain('2 steps happen in another diagram and are shown as words.')
    expect(previewSvgOf()).toContain('<animateMotion')
    // The reduced-motion limit is the format's own, said whatever the reader's setting is, and the
    // auto look follows the viewer's computer, not this page. React writes an apostrophe escaped.
    expect(chosen).toContain('may still see it move when it is shown as an image')
    expect(chosen).toContain('Auto follows the viewer&#x27;s system appearance, not the web page&#x27;s own theme.')
  })

  it('lists the scenarios and says step for the one part that plays in another diagram', async () => {
    const away: Flow = {
      id: 'one-away',
      name: 'One away',
      steps: [
        { id: 'a1', type: 'message', edge: 'gateway->orders', caption: 'The gateway asks Orders API to place the order.' },
        { id: 'a2', type: 'note', diagram: 'other', caption: 'Another team walks their own runbook.' },
      ],
    }
    props.model = { ...orders.model, flows: [orders.flow, away] }
    props.playable = [orders.flow, away]
    const listed = panel.draw()
    expect(listed).toContain('>Place an order</option>')
    expect(listed).toContain('>One away</option>')
    choose('export-scenario', '1')
    const said = await vi.waitFor(() => {
      const html = panel.draw()
      expect(html).toContain('1 step happens in another diagram and is shown as words.')
      return html
    })
    expect(said).toContain('1 step happens in another diagram and is shown as words.')
  })

  it('says the auto note only while the auto look is chosen', () => {
    const first = panel.draw()
    expect(first).toContain('Auto follows the viewer&#x27;s system appearance, not the web page&#x27;s own theme.')
    const lit = choose('export-background', 'light')
    expect(lit).not.toContain('Auto follows')
  })

  it('shows a still with its note when the reader has asked for less motion', async () => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)', addEventListener: () => undefined, removeEventListener: () => undefined }) })
    const chosen = await vi.waitFor(() => {
      const html = panel.draw()
      expect(previewSvgOf()).toBeTruthy()
      return html
    })
    expect(chosen).toContain('may still see it move when it is shown as an image')
    expect(previewSvgOf()).not.toContain('<animate')
  })

  it('draws a still once the reader turns on reduced motion while the sheet is open', async () => {
    // A browser the test can switch over while the sheet is open, and that tells the sheet when it does.
    let reduced = false
    const listeners: Array<() => void> = []
    vi.stubGlobal('window', {
      matchMedia: (query: string) => ({
        get matches() {
          return query === '(prefers-reduced-motion: reduce)' && reduced
        },
        addEventListener: (_: 'change', listener: () => void) => {
          listeners.push(listener)
        },
        removeEventListener: (_: 'change', listener: () => void) => {
          const at = listeners.indexOf(listener)
          if (at >= 0) listeners.splice(at, 1)
        },
      }),
    })
    panel.draw()
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
    })
    expect(listeners).toHaveLength(1)
    reduced = true
    for (const listener of [...listeners]) listener()
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).not.toContain('<animate')
    })
  })

  it('says when the minute of the file trims a long scenario', async () => {
    const steps = Array.from({ length: 12 }, (_, at): Step => ({ id: `s${at + 1}`, type: 'note', caption: LONG_CAPTION }))
    const long: Flow = { id: 'long', name: 'The whole outage', steps }
    props.model = { ...orders.model, flows: [long] }
    props.playable = [long]
    const trimmed = await vi.waitFor(() => {
      const html = panel.draw()
      expect(html).toContain('Long scenario: the file shows the first 10 of 12 steps (60 s).')
      return html
    })
    expect(trimmed).toContain('Long scenario: the file shows the first 10 of 12 steps (60 s).')
  })

  it('falls back to the first scenario when the chosen index falls out of range', async () => {
    const away: Flow = {
      id: 'one-away',
      name: 'One away',
      steps: [
        { id: 'a1', type: 'message', edge: 'gateway->orders', caption: 'The gateway asks Orders API to place the order.' },
        { id: 'a2', type: 'note', diagram: 'other', caption: 'Another team walks their own runbook.' },
      ],
    }
    props.model = { ...orders.model, flows: [orders.flow, away] }
    props.playable = [orders.flow, away]
    panel.draw()
    choose('export-scenario', '1')
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('The gateway asks Orders API')
    })
    props.model = { ...orders.model, flows: [orders.flow] }
    props.playable = [orders.flow]
    const back = panel.draw()
    expect(back).toContain('value="0"')
    expect(back).toContain('>Place an order</option>')
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('A customer orders')
    })
  })
})

describe('the fetch behind the preview', () => {
  it('hands the download over once the preview has arrived', async () => {
    panel.draw()
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
    })
    expect(handed).not.toBeNull()
    expect(typeof handed?.download).toBe('function')
  })

  it('keeps the download closed while the emitter is on its way', () => {
    const giveBack = withoutEmitter('held')
    try {
      const html = panel.draw()
      expect(html).not.toContain('The preview could not be loaded')
      expect(handed).toBeNull()
    } finally {
      giveBack()
    }
  })

  it('says the preview could not be loaded when the emitter does not arrive, and keeps the download closed', async () => {
    const giveBack = withoutEmitter('gone')
    try {
      const said = await vi.waitFor(() => {
        const html = panel.draw()
        expect(html).toContain('The preview could not be loaded. Check the connection and choose the scenario again.')
        return html
      })
      expect(said).not.toContain('happens in another diagram')
      expect(shown).toBeNull()
      expect(handed).toBeNull()
    } finally {
      giveBack()
    }
  })

  it('takes the preview and the download back when the last scenario goes while the sheet stays open', async () => {
    panel.draw()
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
    })
    expect(handed).not.toBeNull()
    props.playable = []
    const gone = panel.draw()
    expect(previewSvgOf()).toBe('')
    expect(gone).not.toContain('>Scenario</span>')
    expect(handed).toBeNull()
  })

  it('clears the preview and closes the download when a later generation does not arrive', async () => {
    panel.draw()
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
    })
    expect(handed).not.toBeNull()
    const giveBack = withoutEmitter('gone')
    try {
      // A new generation is asked for by any change of the choices; the model is one of them.
      props.model = { ...orders.model }
      await vi.waitFor(() => {
        const html = panel.draw()
        expect(html).toContain('The preview could not be loaded. Check the connection and choose the scenario again.')
        return html
      })
      expect(previewSvgOf()).toBe('')
      expect(handed).toBeNull()
    } finally {
      giveBack()
    }
  })

  it('refreshes the download on a scale change while the preview stays drawn at 1×', async () => {
    panel.draw()
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
    })
    const firstDownload = handed!.download
    props.scale = 3
    await vi.waitFor(() => {
      panel.draw()
      expect(handed).not.toBeNull()
      expect(handed?.download).not.toBe(firstDownload)
    })
    await handed!.download()
    expect(vi.mocked(exportScenarioSvg)).toHaveBeenCalledWith(orders.model, 'home', [core], orders.flow, { look: 'auto', scale: 3, legend: true }, 'Orders system')
    expect(previewSvgOf()).toContain('<animateMotion')
  })
})

describe('the download of an Animated SVG', () => {
  it('asks for the file with the diagram, the packs, the scenario and the choices made', async () => {
    panel.draw()
    // The download opens only when the preview — and with it the warnings — is on screen, so the test waits for it.
    await vi.waitFor(() => {
      panel.draw()
      expect(previewSvgOf()).toContain('<animateMotion')
    })
    await handed!.download()
    expect(vi.mocked(exportScenarioSvg)).toHaveBeenCalledOnce()
    expect(vi.mocked(exportScenarioSvg)).toHaveBeenCalledWith(orders.model, 'home', [core], orders.flow, { look: 'auto', scale: 2, legend: true }, 'Orders system')
  })
})
