import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredDiagram } from '../io/storage.ts'
import { installCatalog } from '../i18n/catalog.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { translate } from '../i18n/catalog.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { BUNDLED_SAMPLES } from '../state/examples.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { model, node } from '../testing/fixtures.ts'

// The empty canvas offers to open an example and to drop in a piece, which need a view to move. Nothing here has one.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

// It is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

import { EmptyCanvas } from './EmptyCanvas.tsx'

const draw = () => renderToStaticMarkup(<EmptyCanvas />)

const ROOT: StoredDiagram = {
  id: 'root',
  name: 'Untitled system overview',
  model: model([]),
  viewport: { x: 0, y: 0, zoom: 1 },
  savedAt: 1,
  systemId: 'sys',
  parent: null,
}

let saved: string | null = null
const storage = { getItem: (key: string) => (key === 'sruja' ? saved : null), setItem: () => undefined, removeItem: () => undefined }

/** Keeps one system with these diagrams and opens the one named. */
function keepSystem({ systemName = 'Untitled system', diagrams = [ROOT], open = ROOT }: { systemName?: string; diagrams?: StoredDiagram[]; open?: StoredDiagram } = {}) {
  saved = JSON.stringify({
    version: 3,
    open: open.id,
    prefs: {},
    diagrams,
    systems: { sys: { id: 'sys', name: systemName, rootDiagramId: 'root', createdAt: '', updatedAt: '' } },
  })
  useDiagrams.setState({ id: open.id, name: open.name, listing: diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
}

describe('the empty canvas', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([]))
    useUi.setState({ paletteOpen: true, tips: false })
    useWalkthrough.setState({ sampleRefused: false, at: null })
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    keepSystem()
  })

  it('puts Add a block first, then describe, import, drawing chat and the sample route, and keeps the rest behind a closed disclosure', () => {
    useUi.setState({ tips: true })
    const [start, more] = draw().split('<details class="canvas-empty__more">')
    expect(start?.match(/<button /g)).toHaveLength(6)
    const order = ['Add a block', 'Describe your system', 'Import existing system', 'Draw with Sruja', 'Take the walkthrough', 'Orders example']
    const positions = order.map(name => start?.indexOf(name) ?? -1)
    expect(positions.every(position => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(start?.match(/button--primary/g)).toHaveLength(1)
    expect(start).toContain('id="empty-add-block"')
    expect(start).toContain('id="empty-import"')
    expect(start).toContain(translate('en', 'walkthrough.offer'))
    expect(start).not.toContain('Not now')
    expect(more).toContain('<summary>More ways to start</summary>')
    expect(more).not.toContain('Describe your system')
    expect(more).not.toContain('Show diagrams')
  })

  it('offers the guided walkthrough on the first screen only while the offer is on show and the walkthrough idle, and never beside a refusal the bar already explains', () => {
    useUi.setState({ tips: false })
    expect(draw()).not.toContain('Take the walkthrough')
    expect(draw()).toContain('Orders example')
    // The caption then names the sample alone, and promises no guided route.
    expect(draw()).toContain(translate('en', 'walkthrough.sampleOnly'))
    expect(draw()).not.toContain(translate('en', 'walkthrough.offer'))

    useUi.setState({ tips: true })
    expect(draw()).toContain('Take the walkthrough')
    expect(draw()).toContain(translate('en', 'walkthrough.offer'))

    useWalkthrough.setState({ sampleRefused: true })
    expect(draw()).not.toContain('Take the walkthrough')

    useWalkthrough.setState({ sampleRefused: false, at: 0 })
    expect(draw()).not.toContain('Take the walkthrough')
  })

  it('says the first screen in Spanish when the language is, and keeps the samples as written', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    const [start, more] = draw().split('<details class="canvas-empty__more">')

    expect(start).toContain('Empieza un diagrama de sistema')
    expect(start).toContain('Empieza con el nombre de un bloque')
    for (const words of ['Ejemplo de Orders', 'Describir tu sistema', 'Añadir un bloque', 'Importar un sistema existente']) {
      expect(start).toContain(words)
    }
    // The walkthrough's offer is said in the language too, not left in English beside translated buttons.
    useUi.setState({ tips: true })
    const offered = draw().split('<details class="canvas-empty__more">')[0]
    expect(offered).toContain(esMessages['walkthrough.offer'])
    expect(offered).toContain(esMessages['walkthrough.take'])
    expect(offered).not.toContain('Take the walkthrough')
    expect(more).toContain('<summary>Más formas de empezar</summary>')
    expect(more).toContain('<h3>Diagramas de ejemplo</h3>')
    // The samples are the packs' own content, not chrome: their names stay as written.
    expect(more).toContain('Orders on AWS')
  })

  // A developer with a system of their own should not have to know that a file opens from the Library, or a flowchart
  // from inside Describe: the way in stands on the first screen, and needs only a press.
  it('opens the sheet that imports a system from the button on the first screen, for a pointer or a key', () => {
    vi.mocked(jsxDEV).mockClear()
    draw()
    const opener = vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => (type === 'button' ? [props as { id?: string; children?: unknown; onClick: () => void; 'aria-haspopup'?: string }] : [])).find((props) => props.children === 'Import existing system')

    expect(opener?.id).toBe('empty-import')
    expect(opener?.['aria-haspopup']).toBe('dialog')
    expect(useUi.getState().importing).toBe(false)
    opener?.onClick()
    expect(useUi.getState().importing).toBe(true)
  })

  it('keeps a way to open the hidden palette without requiring a keyboard', () => {
    useUi.setState({ paletteOpen: false, viewOnly: true })
    const html = draw()
    expect(html).not.toContain('Type anywhere')
    expect(html).toContain('Show diagrams')
  })

  // The row of samples is there from the first paint, waiting for the packs: if it arrived only when
  // the packs had loaded, it would push the buttons above it while a click was on its way to one.
  it('offers the sample diagrams from the first paint, waiting for the packs', () => {
    const html = draw()

    expect(html).toContain('Sample diagrams')
    expect(html).toContain('href="https://sruja.ai/examples/"')
    expect(html).toContain('Orders on AWS')
    expect(html).toContain('Orders on Azure')
    expect(html).toContain('Booking service, inside')
    expect(html).toContain('GCP data lake')
    // Nothing can be opened before the packs are in, so the buttons wait, taken up.
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Orders on AWS<\/button>/)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>GCP data lake<\/button>/)
  })

  it('describes each sample in words tied to its button', () => {
    const html = draw()

    for (const sample of BUNDLED_SAMPLES) {
      const describedBy = html.match(new RegExp(`<button[^>]*aria-describedby="([^"]+)"[^>]*>${sample.name}</button>`))?.[1]
      expect(describedBy, sample.name).toBeDefined()
      expect(html).toMatch(new RegExp(`<p[^>]*id="${describedBy}"[^>]*>[^<]+</p>`))
    }
  })

  describe('New system', () => {
    it('is not offered on an untouched blank system, which is one already', () => {
      expect(draw()).not.toContain('New system')
    })

    it('is not offered on a second blank system, whose name was numbered to tell it apart', () => {
      const second = { ...ROOT, name: 'Untitled system (2) overview' }
      keepSystem({ systemName: 'Untitled system (2)', diagrams: [second], open: second })
      expect(draw()).not.toContain('New system')
    })

    it('is offered on an empty diagram of a system that has a block', () => {
      const root = { ...ROOT, model: model([node('api', 'service')]) }
      const inside: StoredDiagram = { ...ROOT, id: 'inside', name: 'api, inside', parent: { diagramId: 'root', blockId: 'api' } }
      keepSystem({ diagrams: [root, inside], open: inside })
      expect(draw()).toContain('New system')
    })

    it('is offered on a blank system that has a share link, which an example opens beside', () => {
      const share = { id: 'abcdefghij123456', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2099-01-01T00:00:00.000Z', of: 'a-b' }
      vi.stubGlobal('localStorage', { ...storage, getItem: (key: string) => (key === 'sruja:shares' ? JSON.stringify({ root: share }) : null) })
      try {
        expect(draw()).toContain('New system')
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('is offered once the system or its diagram has a name of its own', () => {
      const named = { ...ROOT, name: 'Payments overview' }
      keepSystem({ systemName: 'Payments', diagrams: [named], open: named })
      expect(draw()).toContain('New system')

      const renamed = { ...ROOT, name: 'Checkout' }
      keepSystem({ diagrams: [renamed], open: renamed })
      expect(draw()).toContain('New system')
    })
  })
})
