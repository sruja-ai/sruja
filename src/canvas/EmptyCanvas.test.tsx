import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredDiagram } from '../io/storage.ts'
import { installCatalog } from '../i18n/catalog.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { model, node } from '../testing/fixtures.ts'

// Dropping in a piece needs a view to move. Nothing here has one.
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

  it('puts drawing, import, the deployment check and an example route first, and groups the rest behind More ways to start', () => {
    useUi.setState({ tips: true })
    const [top, more] = draw().split('<details class="canvas-empty__more">')
    // The top level is the three routes the first screen is for — drawing, the check, an example — beside the import door.
    expect(top!.match(/<button /g)).toHaveLength(3) // Add a block, Import existing system, Open an example; the check is a link
    const order = ['Add a block', 'Import existing system', 'Check a deployment', 'Open an example']
    const positions = order.map(name => top!.indexOf(name))
    expect(positions.every(position => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(top!.match(/button--primary/g)).toHaveLength(1)
    expect(top).toContain('id="empty-add-block"')
    expect(top).toContain('id="empty-import"')
    // The words-to-diagram start and drawing chat wait in the group, so one screen does not offer five equal choices.
    for (const words of ['Describe your system', 'Drawing chat']) {
      expect(top).not.toContain(words)
      expect(more).toContain(words)
    }
    expect(more).toContain('<summary>More ways to start</summary>')
    expect(top).not.toContain('Not now')
    expect(top).not.toContain('Show diagrams')
  })

  it('checks a deployment in the same tab, says what it checks, and keeps coding-agent setup off the first screen', () => {
    const html = draw()!
    const anchor = html.match(/<a class="button" href="\?check=1"[^>]*>[^<]*<\/a>/)
    expect(anchor).toBeTruthy()
    expect(anchor![0]).not.toContain('target=')
    expect(anchor![0]).toContain('Check a deployment')
    expect(html).toContain('Compose or Kubernetes')
    expect(html).not.toMatch(/Codex|Claude Code|coding agent|MCP/i)
  })

  it('opens the Library for an example without putting the walkthrough away', () => {
    vi.mocked(jsxDEV).mockClear()
    useUi.setState({ tips: true })
    draw()
    const opener = vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => (type === 'button' ? [props as { id?: string; children?: unknown; onClick: () => void }] : [])).find((props) => props.children === 'Open an example')

    expect(opener).toBeTruthy()
    opener?.onClick()
    expect(useUi.getState().library).toBe(true)
    // Browsing examples is not starting a diagram of one's own, so the walkthrough's offer stands.
    expect(useUi.getState().tips).toBe(true)
  })

  it('keeps the sample catalog and walkthrough off the canvas on first and return visits', () => {
    for (const tips of [true, false]) {
      useUi.setState({ tips })
      const html = draw()!
      expect(html).not.toMatch(/walkthrough|sample diagrams/i)
      expect(html).not.toMatch(/Orders on AWS|GCP data lake/)
    }
  })

  it('says the first screen in Spanish when the language is, with the rest behind Más formas de empezar', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    const [start, more] = draw().split('<details class="canvas-empty__more">')

    expect(start).toContain('Empieza un diagrama de sistema')
    expect(start).toContain('Empieza con el nombre de un bloque')
    for (const words of ['Añadir un bloque', 'Importar un sistema existente', 'Comprobar un despliegue', 'Abrir un ejemplo']) {
      expect(start).toContain(words)
    }
    expect(start).not.toContain('Describir tu sistema')
    expect(more).toContain('Describir tu sistema')
    // The drawing chat was the one start left in English beside its translated neighbours.
    expect(more).toContain('Chat para dibujar')
    expect(more).not.toContain('Drawing chat')
    expect(more).toContain('<summary>Más formas de empezar</summary>')
    expect(more).not.toContain(esMessages['walkthrough.take'])
    expect(more).not.toContain(esMessages['library.examples'])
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
