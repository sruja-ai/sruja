import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { diagramLabel } from './diagramSidebarState.ts'
import { MapTreeRow } from './MapTreeRow.tsx'

/*
 * The row's rename box and its menu read their keys themselves, in MapTreeRow.tsx: the source is
 * read here, the way the canvas's keyboard is (src/canvas/keyboard.test.ts), because a key with the
 * focus on a menu item needs a page to be pressed in, which the static markup cannot do.
 */
describe("the keys of a row's own controls", () => {
  it('the menu keeps its own', () => {
    const [source] = Object.values(import.meta.glob<string>('./MapTreeRow.tsx', { eager: true, query: '?raw', import: 'default' }))

    // The menu keeps every key that bubbles into it, Escape among them.
    expect(source).toMatch(/event\.stopPropagation\(\)\s*\n[^\n]*\n\s*if \(event\.key === 'Escape' \|\| event\.key === 'Tab'\) return onMenu\('close'\)/)
  })

  it('hands the keys back to the row when its rename is done from the keys, and resolves it once', () => {
    const [source] = Object.values(import.meta.glob<string>('./MapTreeRow.tsx', { eager: true, query: '?raw', import: 'default' }))

    // Enter and Escape finish the box where it stands: the row's line takes the focus while the box
    // is still mounted, so the focus never falls to the page for the canvas to read. The blur that
    // follows the box away reads none of it — the rename resolves once, on the key that resolved it.
    // A blur from a press elsewhere keeps its own course: it commits, and steals no focus.
    expect(source).toMatch(/if \(event\.key === 'Enter'\) \{\s*resolved\.current = true\s*saveName\(event\.currentTarget\.value, false\)\s*onRenameDone\(row\.id\)/)
    expect(source).toMatch(/if \(event\.key === 'Escape'\) \{\s*resolved\.current = true\s*cancelRenameDraft\(draft\.current, row\.id, onRename\)\s*onRenameDone\(row\.id\)/)
    // Told that the focus left because the page is going away or out of sight, the box writes the name and stays.
    expect(source).toMatch(/saveName\(resolved\.current \? '' : event\.target\.value, focusStays\(event\)\)/)
  })
})

// The freshness of a diagram (roadmap #174), in words beside the row and for a screen reader.
describe('the freshness of a row', () => {
  const base = (over: Record<string, unknown> = {}) => ({
    id: 'd1',
    name: 'Payments overview',
    level: undefined,
    from: null,
    own: 0,
    total: 0,
    inside: [],
    children: [],
    ...over,
  })
  const noop = () => {}
  const drawn = (row: Record<string, unknown>) =>
    renderToStaticMarkup(
      <MapTreeRow
        row={row as never}
        depth={0}
        matched={false}
        needle=""
        folded={false}
        current={false}
        focused={false}
        onRenameDone={noop}
        onToggle={noop}
        onOpen={noop}
        onFocusRow={noop}
        onMenu={noop}
        onRename={() => true}
      />,
    )

  it('marks a diagram never reviewed, with the words for a screen reader', () => {
    const said = drawn(base({ freshness: ['Never reviewed', 'no changes since review'] }))

    expect(said).not.toContain('map-tree__status')
    expect(said).toContain('Never reviewed')
  })

  it('marks changes since the review by their count, with the words behind the mark', () => {
    const said = drawn(base({ facets: { changed: true }, freshness: ['Reviewed by Asha on 2026-12-03', '3 changes since review'] }))

    expect(said).toContain('data-status="~"')
    expect(said).toContain('3 changes since review')
  })

  it('marks a comparison it cannot make, and a partial deployment reading', () => {
    const said = drawn(base({ freshness: ['Reviewed by Asha on 2026-12-03', 'Comparison unavailable', '0 changes since review'] }))
    expect(said).toContain('Comparison unavailable')

    const partial = drawn(base({ freshness: ['Reviewed by Asha on 2026-12-03', 'no changes since review', 'snapshot 2026-12-10: 2 unresolved, partial file', 'a partial file cannot certify the drawing'] }))
    expect(partial).toContain('partial')
  })

  it('says nothing extra where the review stands and the drawing matches it', () => {
    const said = drawn(base({ freshness: ['Reviewed by Asha on 2026-12-03', 'no changes since review'] }))

    expect(said).not.toContain('not reviewed')
    expect(said).not.toContain('map-tree__freshness')
    expect(said).not.toContain('no comparison')
  })

  it('marks a row that hangs beside its block as a named view, with the label it was given', () => {
    const said = drawn(base({ view: 'Deployment' }))

    expect(said).toContain('view · Deployment')
  })
})

describe('the freshness words on touch (PR review)', () => {
  const base = (over: Record<string, unknown> = {}) => ({
    id: 'd1',
    name: 'Payments overview',
    level: undefined,
    from: null,
    own: 0,
    total: 0,
    inside: [],
    children: [],
    freshness: ['Reviewed by Asha on 2026-12-18', '1 change since review'],
    ...over,
  })
  const noop = () => {}
  const drawn = (row: Record<string, unknown>, menuOpen = false) =>
    renderToStaticMarkup(
      <MapTreeRow
        row={row as never}
        depth={0}
        matched={false}
        needle=""
        folded={false}
        current={false}
        focused={false}
        onRenameDone={noop}
        onToggle={noop}
        onOpen={noop}
        onFocusRow={noop}
        onMenu={noop}
        onRename={() => true}
        menuOpen={menuOpen}
      />,
    )

  it('the mark stays out of the press path: a span, not a control', () => {
    const said = drawn(base())

    expect(said).toContain('class="map-tree__preview"')
    expect(said).not.toContain('map-tree__freshness is-open')
  })

  it('with the row menu open, the words stand on the page where touch can read them', () => {
    const said = drawn(base(), true)

    expect(said).toContain('Reviewed by Asha on 2026-12-18 · 1 change since review')
  })
})

// The count beside a row: its own open questions, and those with the diagrams beneath, named for a pointer and a screen reader.
describe('the count of a row', () => {
  const base = (over: Record<string, unknown> = {}) => ({
    id: 'd1',
    name: 'Orders system example',
    level: undefined,
    from: null,
    own: 0,
    total: 0,
    inside: [],
    children: [],
    ...over,
  })
  const noop = () => {}
  const drawn = (row: Record<string, unknown>) =>
    renderToStaticMarkup(
      <MapTreeRow
        row={row as never}
        depth={0}
        matched={false}
        needle=""
        folded={false}
        current={false}
        focused={false}
        onRenameDone={noop}
        onToggle={noop}
        onOpen={noop}
        onFocusRow={noop}
        onMenu={noop}
        onRename={() => true}
      />,
    )

  /** The text a reader takes from the row's own content once everything hidden from the reader is left out, as one that
   *  does not honour a name put on a span with no role takes it. Walks the markup's tags; no document is built. */
  const heard = (html: string): string => {
    const open: boolean[] = []
    let text = ''
    for (const [, closing, , attributes, words] of html.matchAll(/<(\/?)([\w-]+)([^>]*?)>|([^<]+)/g)) {
      if (words !== undefined) {
        if (!open.some(Boolean)) text += words + ' '
      } else if (closing) {
        open.pop()
      } else if (!attributes?.endsWith('/')) {
        open.push(/\baria-hidden="true"/.test(attributes ?? ''))
      }
    }
    return text.replace(/\s+/g, ' ').trim()
  }

  it('names its two numbers: the open questions of its own, and those with the diagrams beneath', () => {
    const said = drawn(base({ own: 9, total: 10 }))
    const words = '9 open questions of its own, 10 with the diagrams beneath'

    expect(heard(said)).toContain(words)
    expect(heard(said).match(/\b9\b/g)).toHaveLength(1)
    expect(heard(said).match(/\b10\b/g)).toHaveLength(1)
  })

  it('names the one number alone where nothing lies beneath, and says one question in the singular', () => {
    const said = drawn(base({ own: 1, total: 1 }))

    expect(heard(said)).toContain('1 open question')
  })

  it('says none of its own by name when everything counted lies beneath', () => {
    const said = drawn(base({ own: 0, total: 9 }))
    const words = '0 open questions of its own, 9 with the diagrams beneath'

    expect(heard(said)).toContain(words)
  })

  it('shows one status with proven before unverified before drift', () => {
    const status = (proven: number, unverified: number) => drawn(base({ counts: { proven, unverified }, facets: { drift: true } })).match(/data-status="(.)"/g)
    expect(status(1, 2)).toEqual(['data-status="!"'])
    expect(status(0, 2)).toEqual(['data-status="?"'])
    expect(status(0, 0)).toEqual(['data-status="~"'])
  })

  it('shortens only complete parent prefixes for display', () => {
    expect(diagramLabel('Orders, inside', 'Orders')).toBe('inside')
    expect(diagramLabel('Orders API', 'Orders')).toBe('Orders API')
    expect(diagramLabel('Orders', 'Orders')).toBe('Orders')
  })
})
