import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { coreFindings, edge, model, node, openedTrap, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { summariesOf } from '../io/diagrams.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike, StoredDiagram } from '../io/storage.ts'
import { findingKey } from '../rules/types.ts'

// The line is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { HelpSheet } from './HelpSheet.tsx'
import { StatusBar } from './StatusBar.tsx'

/** What the line says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

/** How the count of questions is drawn: as a button or as plain words, and what it says. */
function questionCount(html: string) {
  const element = html.match(/<(?<what>button|span)\b[^>]*>(?<said>\d+ questions?)<\/\1>/)
  return element ? { what: element.groups?.what, said: element.groups?.said } : null
}

describe('the status line', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('keeps a single Help control beside the legend without the shortcut tutorial or external links', () => {
    const html = renderToStaticMarkup(<StatusBar />)
    expect(html).toContain('>Help</button>')
    expect(html).not.toContain('Shift+drag')
    expect(html).not.toContain('href=')
    expect(html).toContain('>Legend</button>')
  })

  // The hint of the tool in use floats over the canvas (canvas/ToolHint.tsx): a word of it here could stretch the line
  // onto a second row, and stretch it is what moved every block on the canvas in the middle of a connect.
  it('leaves the next click of the connect tool to the floating hint, so no word of it can stretch this line', () => {
    useUi.setState({ tool: 'connect', linkFrom: 'svc1' })

    expect(words(renderToStaticMarkup(<StatusBar />))).not.toContain('Link from Service 1')
    expect(words(renderToStaticMarkup(<StatusBar />))).not.toContain('Connect: click the block the link starts from.')
  })

  it('leaves the hint of the box tool to the floating one too', () => {
    useUi.getState().setTool('box')

    expect(words(renderToStaticMarkup(<StatusBar />))).not.toContain('Box select: drag on empty canvas.')
  })

  it('keeps documentation and source links with the searchable shortcuts', () => {
    const html = renderToStaticMarkup(<HelpSheet />)
    const drawn = [...html.matchAll(/<a\b(?<attributes>[^>]*)>(?<inside>.*?)<\/a>/g)].map((match) => ({
      href: match.groups?.attributes?.match(/href="([^"]*)"/)?.[1],
      attributes: match.groups?.attributes ?? '',
      // What someone who cannot see the arrow is told instead.
      said: (match.groups?.inside ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    }))

    // Both are the one repository: its README is the guide, and the source is beside it.
    expect(drawn).toEqual([
      { href: 'https://github.com/sruja-ai/sruja#getting-started', attributes: expect.stringContaining('target="_blank" rel="noopener noreferrer"'), said: 'Documentation (opens in a new tab)' },
      { href: 'https://github.com/sruja-ai/sruja', attributes: expect.stringContaining('target="_blank" rel="noopener noreferrer"'), said: 'Source on GitHub (opens in a new tab)' },
    ])
  })

  it('makes the count of questions a button while the review is not on show, since it is the way to the review from the line', () => {
    // Both panels put away, as they start in a window under 1100 wide, where nothing else on screen leads to the review.
    useUi.setState({ panelOpen: false, paletteOpen: false })

    expect(questionCount(renderToStaticMarkup(<StatusBar />))).toEqual({ what: 'button', said: expect.stringMatching(/^\d+ questions?$/) })
  })

  it('makes it a button too while the panel shows another tab', () => {
    useUi.setState({ panelOpen: true, tab: 'properties' })

    expect(questionCount(renderToStaticMarkup(<StatusBar />))?.what).toBe('button')
  })

  it('leaves it as plain words while the review is on show, since then there is nothing to open', () => {
    useUi.setState({ panelOpen: true, tab: 'review' })

    expect(questionCount(renderToStaticMarkup(<StatusBar />))).toEqual({ what: 'span', said: expect.stringMatching(/^\d+ questions?$/) })
  })

  describe('on a phone, where the review covers the diagram', () => {
    beforeEach(() => vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' }) }))
    afterEach(() => vi.unstubAllGlobals())

    it('names the way to the review by what a press shows, with the count the review has', () => {
      useUi.setState({ panelOpen: false })
      const questions = useDiagram.getState().findings.length
      const html = renderToStaticMarkup(<StatusBar />)

      expect(html).toMatch(new RegExp(`<button[^>]*>See ${questions} questions</button>`))
      expect(html.match(/id="review-trigger"/g)).toHaveLength(1)
    })

    it('leaves out the count of what is selected, which would take a row from the canvas', () => {
      useUi.setState({ panelOpen: false, selected: { nodes: ['svc1'], edges: [] } })

      expect(words(renderToStaticMarkup(<StatusBar />))).not.toContain('1 selected')
    })

    it('only counts while the review is on show', () => {
      useUi.setState({ panelOpen: true, tab: 'review' })

      expect(questionCount(renderToStaticMarkup(<StatusBar />))?.what).toBe('span')
    })

    it('keeps the plain count of a diagram that asks nothing', async () => {
      await useDiagram.getState().open(model([]))
      useUi.setState({ panelOpen: false })

      expect(questionCount(renderToStaticMarkup(<StatusBar />))).toEqual({ what: 'button', said: '0 questions' })
    })
  })

  it('says what the button does when a pointer rests on it, as the other count of the line that is a button does', () => {
    useUi.setState({ panelOpen: false })

    const button = renderToStaticMarkup(<StatusBar />).match(/<button\b[^>]*>\d+ questions?<\/button>/)?.[0]

    expect(button).toMatch(/title="[^"]+"/)
  })

  it('says nothing of the save any more: the line under the name says where the diagram lives, said once', () => {
    useUi.setState({ saved: 'saved' })

    const said = renderToStaticMarkup(<StatusBar />)

    expect(said).not.toContain('Saved in this browser')
    expect(said).not.toContain('Not saved')
    expect(said).not.toContain('Saving…')
  })

  it('says why nothing moves while a change is previewed, in place of the keys of the tools, and nothing of a preview when the drawing is only looked at', () => {
    useUi.setState({ previewLock: true })

    const previewed = words(renderToStaticMarkup(<StatusBar />))

    expect(previewed).toContain('Preview mode · Editing is paused.')
    expect(previewed).not.toContain('Shift+drag')

    useUi.setState({ previewLock: false, viewOnly: true })

    const looking = words(renderToStaticMarkup(<StatusBar />))

    expect(looking).not.toContain('previewed')
    expect(looking).not.toContain('Shift+drag')
    useUi.setState({ viewOnly: false })
  })
})

/*
 * The line under the canvas also says what the whole system asks (the systems change, phase 5A):
 * the diagram's own count, and, when it is not the same, the system's beside it. The review tab's
 * badge stays the diagram's own, wherever the questions sit.
 */
describe('the status line of a system', () => {
  /** The browser's storage the diagrams are kept in, filled anew for each test. */
  let backing: StorageLike

  /** The plan's fixture, as kept: Payments asking 2 / 3 / 4 / 0, root on screen. */
  const openPayments = async (): Promise<void> => {
    const ask = async (id: string, name: string, open: number, over: Partial<StoredDiagram> = {}, blocks: string[] = []): Promise<StoredDiagram> => {
      const kept = await openedTrap()
      const drawn = { ...kept, nodes: [...kept.nodes, ...blocks.map((id) => node(id, 'service'))] }
      const aside = coreFindings(drawn).slice(open).map((finding) => findingKey(finding))
      return stored(id, name, [], { ...over, model: { ...drawn, dismissed: aside } })
    }
    const root = await ask('root', 'Payments overview', 2, { systemId: 'pay' }, ['api', 'ledger'])
    const api = await ask('api', 'Payment API', 3, { systemId: 'pay', parent: { diagramId: 'root', blockId: 'api' } }, ['fraud'])
    const fraud = await ask('fraud', 'Fraud detection', 4, { systemId: 'pay', parent: { diagramId: 'api', blockId: 'fraud' } })
    const ledger = await ask('ledger', 'Ledger', 0, { systemId: 'pay', parent: { diagramId: 'root', blockId: 'ledger' } })
    const diagrams = [root, api, fraud, ledger]
    const entries = new Map<string, string>()
    backing = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    const saved = savedWith(diagrams, { open: 'root', systems: { pay: systemRecord('pay', 'Payments', 'root') } })
    saveSaved(saved, backing)
    useDiagrams.setState({ listing: summariesOf(saved), id: 'root', name: 'Payments overview' })
    await useDiagram.getState().open(root.model)
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  }

  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('adds what the whole system asks beside what this diagram asks', async () => {
    await openPayments()
    useDiagramStorage(backing)

    const said = words(renderToStaticMarkup(<StatusBar />))
    expect(said).toContain('2 questions')
    expect(said).toContain('9 questions in system')
  })

  it('says the system count only where it is not the diagram count again', async () => {
    // A system of one diagram asks what its one diagram asks: the same number twice says nothing.
    const entries = new Map<string, string>()
    backing = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    }
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(backing)
    const alone = stored('alone', 'Alone', [], { systemId: 'solo', model: model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]) })
    const saved = savedWith([alone], { open: 'alone', systems: { solo: systemRecord('solo', 'Alone', 'alone') } })
    saveSaved(saved, backing)
    useDiagrams.setState({ listing: summariesOf(saved), id: 'alone', name: 'Alone' })
    await useDiagram.getState().open(alone.model)

    expect(words(renderToStaticMarkup(<StatusBar />))).not.toContain('in system')
  })

  describe('on a phone', () => {
    beforeEach(() => vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' }) }))
    afterEach(() => vi.unstubAllGlobals())

    it('labels the other diagrams count beside the diagram button without contradicting it', async () => {
      await openPayments()
      useDiagramStorage(backing)
      useUi.setState({ panelOpen: false })

      const html = renderToStaticMarkup(<StatusBar />)
      const said = words(html)
      expect(html).toMatch(/<button[^>]*>See 2 questions<\/button>/)
      expect(said).toContain('7 questions in other diagrams')
      expect(html).toContain('title="9 questions in the whole system (2 questions in this diagram)."')
      expect(said).not.toContain('9 questions in system')
    })

    it('includes a single extra question in other diagrams', async () => {
      const ask = async (id: string, name: string, open: number, over: Partial<StoredDiagram> = {}, blocks: string[] = []): Promise<StoredDiagram> => {
        const kept = await openedTrap()
        const drawn = { ...kept, nodes: [...kept.nodes, ...blocks.map((blockId) => node(blockId, 'service'))] }
        const aside = coreFindings(drawn).slice(open).map((finding) => findingKey(finding))
        return stored(id, name, [], { ...over, model: { ...drawn, dismissed: aside } })
      }
      const root = await ask('root-one', 'Payments overview', 2, { systemId: 'pay-one' }, ['api-one'])
      const api = await ask('api-one', 'Payment API', 1, { systemId: 'pay-one', parent: { diagramId: 'root-one', blockId: 'api-one' } })
      const entries = new Map<string, string>()
      backing = {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => void entries.set(key, value),
        removeItem: (key: string) => void entries.delete(key),
      }
      useDiagrams.setState(createDiagramsState(), true)
      const saved = savedWith([root, api], { open: 'root-one', systems: { 'pay-one': systemRecord('pay-one', 'Payments', 'root-one') } })
      saveSaved(saved, backing)
      useDiagrams.setState({ listing: summariesOf(saved), id: 'root-one', name: 'Payments overview' })
      await useDiagram.getState().open(root.model)
      useDiagramStorage(backing)
      useUi.setState({ panelOpen: false })

      const html = renderToStaticMarkup(<StatusBar />)
      const said = words(html)
      expect(html).toMatch(/<button[^>]*>See 2 questions<\/button>/)
      expect(said).toContain('1 question in other diagrams')
      expect(html).toContain('title="3 questions in the whole system (2 questions in this diagram)."')
    })

    it('says nothing of other diagrams when they ask nothing', async () => {
      const entries = new Map<string, string>()
      backing = {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => void entries.set(key, value),
        removeItem: (key: string) => void entries.delete(key),
      }
      useDiagrams.setState(createDiagramsState(), true)
      useDiagramStorage(backing)
      const alone = stored('alone', 'Alone', [], { systemId: 'solo', model: model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]) })
      const saved = savedWith([alone], { open: 'alone', systems: { solo: systemRecord('solo', 'Alone', 'alone') } })
      saveSaved(saved, backing)
      useDiagrams.setState({ listing: summariesOf(saved), id: 'alone', name: 'Alone' })
      await useDiagram.getState().open(alone.model)
      useUi.setState({ panelOpen: false })

      const said = words(renderToStaticMarkup(<StatusBar />))
      expect(said).not.toContain('other diagrams')
      expect(said).not.toContain('in system')
    })
  })
})
