import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The status line asks the canvas only how far it is zoomed. Nothing here has a canvas to zoom.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useViewport: () => ({ x: 0, y: 0, zoom: 1 }) }))

// The line is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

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

  it('teaches the keys of the tools while nothing else is being done, since the canvas no longer carries their buttons', () => {
    const said = words(renderToStaticMarkup(<StatusBar />))

    expect(said).toContain('Shift+L to connect')
    expect(said).toContain('Shift+drag')
    expect(said).toContain('Space')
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

  it('leads to the documentation and to the source, and to nowhere else', () => {
    const html = renderToStaticMarkup(<StatusBar />)
    const drawn = [...html.matchAll(/<a\b(?<attributes>[^>]*)>(?<inside>.*?)<\/a>/g)].map((match) => ({
      href: match.groups?.attributes?.match(/href="([^"]*)"/)?.[1],
      attributes: match.groups?.attributes ?? '',
      // What someone who cannot see the arrow is told instead.
      said: (match.groups?.inside ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    }))

    // Both are the one repository: its README is the guide, and the source is beside it.
    expect(drawn).toEqual([
      { href: 'https://github.com/sruja-ai/sruja#getting-started', attributes: expect.stringContaining('target="_blank" rel="noopener noreferrer"'), said: 'Documentation (opens in a new tab)' },
      { href: 'https://github.com/sruja-ai/sruja', attributes: expect.stringContaining('target="_blank" rel="noopener noreferrer"'), said: 'Source code (opens in a new tab)' },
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
})
