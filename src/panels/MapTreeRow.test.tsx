import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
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
    expect(source).toMatch(/event\.stopPropagation\(\)\s*\n\s*if \(event\.key === 'Escape'\) onMenu\('close'\)/)
  })

  it('hands the keys back to the row when its rename is done from the keys, and resolves it once', () => {
    const [source] = Object.values(import.meta.glob<string>('./MapTreeRow.tsx', { eager: true, query: '?raw', import: 'default' }))

    // Enter and Escape finish the box where it stands: the row's line takes the focus while the box
    // is still mounted, so the focus never falls to the page for the canvas to read. The blur that
    // follows the box away reads none of it — the rename resolves once, on the key that resolved it.
    // A blur from a press elsewhere keeps its own course: it commits, and steals no focus.
    expect(source).toMatch(/if \(event\.key === 'Enter'\) \{\s*resolved\.current = true\s*onRename\(saidName\(event\.currentTarget\.value\)\)\s*onRenameDone\(row\.id\)/)
    expect(source).toMatch(/if \(event\.key === 'Escape'\) \{\s*resolved\.current = true\s*onRename\(null\)\s*onRenameDone\(row\.id\)/)
    expect(source).toMatch(/onBlur=\{\(event\) => \{[\s\S]{0,300}?onRename\(resolved\.current \? null : saidName\(event\.target\.value\)\)/)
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
        onRename={noop}
      />,
    )

  it('marks a diagram never reviewed, with the words for a screen reader', () => {
    const said = drawn(base({ freshness: ['Never reviewed', 'no changes since review'] }))

    expect(said).toContain('not reviewed')
    expect(said).toContain('Never reviewed')
  })

  it('marks changes since the review by their count, with the words behind the mark', () => {
    const said = drawn(base({ freshness: ['Reviewed by Asha on 2026-12-03', '3 changes since review'] }))

    expect(said).toContain('+3')
    expect(said).toContain('3 changes since review')
  })

  it('marks a comparison it cannot make, and a partial deployment reading', () => {
    const said = drawn(base({ freshness: ['Reviewed by Asha on 2026-12-03', 'Comparison unavailable', '0 changes since review'] }))
    expect(said).toContain('no comparison')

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
        onRename={noop}
        menuOpen={menuOpen}
      />,
    )

  it('the mark stays out of the press path: a span, not a control', () => {
    const said = drawn(base())

    expect(said).toMatch(/<span class="map-tree__freshness"/)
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
        onRename={noop}
      />,
    )

  it('names its two numbers: the open questions of its own, and those with the diagrams beneath', () => {
    const said = drawn(base({ own: 9, total: 10 }))
    const words = '9 open questions of its own, 10 with the diagrams beneath'

    // Both numbers carry the words for a pointer; the reader hears them once, from the first.
    expect(said).toContain(`map-tree__questions" title="${words}" aria-label="${words}">9<`)
    expect(said).toContain(`map-tree__total" title="${words}" aria-hidden="true">· 10<`)
  })

  it('names the one number alone where nothing lies beneath, and says one question in the singular', () => {
    const said = drawn(base({ own: 1, total: 1 }))

    expect(said).not.toContain('map-tree__total')
    expect(said).toContain('map-tree__questions" title="1 open question" aria-label="1 open question">1<')
  })
})
