import { beforeEach, describe, expect, it, vi } from 'vitest'

// The new-marker tests draw the marker once, the way a server draws a page, so each store is read as it is now.
vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))
import { renderToStaticMarkup } from 'react-dom/server'
import { ReactFlowProvider } from '@xyflow/react'
import { OpensMarker } from './OpensMarker.tsx'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../../state/diagrams.ts'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../../testing/fixtures.ts'
import { saveSaved } from '../../io/storage.ts'
import type { StorageLike } from '../../io/storage.ts'

/*
 * The card on a marker comes three ways — a rest of the pointer, the Space key and a long press on a touch — and none
 * of them can be pressed in a page that is drawn once. So the wiring is read from the source, as the canvas's other
 * chrome is: the three ways must reach the same show, a long press must never open the diagram a tap would, and the
 * two timers must keep to the pointers they belong to.
 */

// Read at build time, so this test needs nothing from the file system.
const [marker] = Object.values(import.meta.glob<string>('./OpensMarker.tsx', { eager: true, query: '?raw', import: 'default' }))

describe('the card on a marker', () => {
  it('shows through one door, whatever way asked for it: a rest of the pointer and the Space key', () => {
    // The single show, held by the store, so one card at a time is the store's own keeping.
    expect(marker).toMatch(/const showPeek = useCallback\(\(\) => useUi\.getState\(\)\.restOnMarker\(id\), \[id\]\)/)
    expect(marker).toMatch(/useUi\(\(state\) => state\.peekBlock === id\)/)
    // A rest of the pointer, after the 400 ms.
    expect(marker).toMatch(/setTimeout\(showPeek, PEEK_DELAY\)/)
    // The Space key on the marker the keys reached, kept from acting as the button it is. This pins
    // the call to preventDefault in the source and nothing beyond it: whether a prevented keydown
    // also holds a Firefox button's keyup activation back is the browser's own doing, and that
    // proof belongs to a Firefox run, not to a reading of the file.
    expect(marker).toMatch(/if \(event\.key === ' '\) \{\s*event\.preventDefault\(\)\s*event\.stopPropagation\(\)\s*showPeek\(\)/)
    expect(marker).toMatch(/onKeyUp=\{\(event\) => \{\s*\/\/ The rise of the key[\s\S]*?if \(event\.key === ' '\) event\.preventDefault\(\)/)
  })

  it('the timers keep to their pointers: a touch never rests, and a mouse is never armed to hold', () => {
    // The rest arms for a mouse or a pen — never for a touch. A touch that stayed still would have
    // its card race the hold it is meant to wait for: the card at 400 ms, a jitter calling the hold
    // off, and the lift then closing the card and opening the diagram in one.
    expect(marker).toMatch(
      /onPointerEnter=\{\(event\) => \{\s*if \(event\.pointerType === 'touch'\) return\s*if \(rest\.current\) clearTimeout\(rest\.current\)\s*if \(!peeking\) rest\.current = setTimeout\(showPeek, PEEK_DELAY\)/,
    )
    // The hold arms for a touch or a pen — never for a mouse. A mouse held half a second is only a
    // slow click: nothing is armed, so its lift opens the diagram instead of being swallowed, and
    // the flag is cleared however the pointer came, so no hold left over can eat the next click.
    expect(marker).toMatch(
      /onPointerDown=\{\(event\) => \{\s*longPressed\.current = false\s*if \(event\.pointerType === 'mouse'\) return\s*if \(press\.current\) clearTimeout\(press\.current\)/,
    )
  })

  it('a touch that holds the marker for a moment shows the card, and a move or a lift before it cancels', () => {
    expect(marker).toMatch(/press\.current = setTimeout\(\(\) => \{\s*longPressed\.current = true\s*showPeek\(\)\s*\}, LONG_PRESS\)/)
    expect(marker).toMatch(/onPointerMove=\{\(\) => \{\s*if \(press\.current\) clearTimeout\(press\.current\)\s*\}\}/)
    expect(marker).toMatch(/onPointerUp=\{\(\) => \{\s*if \(press\.current\) clearTimeout\(press\.current\)\s*\}\}/)
    expect(marker).toMatch(/onPointerCancel=\{\(\) => \{\s*if \(press\.current\) clearTimeout\(press\.current\)\s*\}\}/)
  })

  it('what leaves the marker closes the card, unless what leaves is a touch', () => {
    expect(marker).toMatch(/onPointerLeave=\{\(event\) => \{\s*if \(event\.pointerType === 'touch'\) return/)
    expect(marker).toContain("if (peeking && event.pointerType === 'mouse') rest.current = setTimeout(closePeek, 180)")
  })

  it('the long press does not open the diagram, and the lift that follows does not close the card it opened', () => {
    // The swallow is the first thing the click meets, ahead of the close and the open: the card the
    // press raised stays standing under the finger, and the diagram does not open in its place.
    expect(marker).toMatch(
      /onClick=\{\(event\) => \{[\s\S]*?if \(longPressed\.current\) \{\s*longPressed\.current = false\s*return\s*\}\s*(?:\/\/[^\n]*\n\s*)*if \(insideId === undefined && views\.length > 0\) \{\s*showPeek\(\)\s*return\s*\}\s*closePeek\(\)\s*openFromMarker\(id\)/,
    )
  })

  it('a press away from the marker closes the card, as moving away does for the pointer', () => {
    expect(marker).toMatch(/document\.addEventListener\('pointerdown', onAway, true\)/)
    expect(marker).toMatch(/!wrap\.current\.contains\(event\.target\)\) closePeek\(\)/)
  })

  it('the marker is reached by the keys: in the tab order, named for the diagram it opens', () => {
    expect(marker).toMatch(/tabIndex=\{0\}/)
    expect(marker).toMatch(/`Open "\$\{target\.name\}"/)
  })

  it('a double press on the marker is the one open, and does not reach the block beneath', () => {
    expect(marker).toMatch(/onDoubleClick=\{\(event\) => \{\s*event\.stopPropagation\(\)\s*\}\}/)
  })
})

/*
 * The mark as it is drawn: it names the diagram it opens, says how many questions are open in that
 * one diagram alone (never a count of everything beneath), and there is no ordinary mark where
 * nothing opens. What is drawn can be pressed at any zoom, so the styles are held to it too.
 */
describe('the mark as it is drawn', () => {
  function fakeStorage(): StorageLike {
    const entries = new Map<string, string>()
    return {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
  }

  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    const storage = fakeStorage()
    useDiagramStorage(storage)
    useDiagrams.setState(createDiagramsState(), true)
    const top = stored('top', 'Payments overview', [
      { ...node('api', 'service'), opens: 'payment-api', views: [{ label: 'Deployment', diagram: 'deployed' }, { label: 'Ghost view', diagram: 'nowhere' }] },
      { ...node('batch', 'service'), views: [{ label: 'Batch process', diagram: 'batched' }] },
    ], { systemId: 's1' })
    const child = stored('payment-api', 'Payment API, inside', [node('db1', 'database'), node('db2', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const batched = stored('batched', 'Batch, in batches', [node('job1', 'job')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'batch' } })
    const quiet = stored('quiet', 'Quiet, inside', [node('lonely', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    void child
    void quiet
    saveSaved(savedWith([top, child, deployed, batched], { systems: { s1: systemRecord('s1', 'Payments', 'top') }, open: 'top' }), storage)
    useDiagrams.getState().adopt({
      id: 'top',
      name: 'Payments overview',
      viewport: null,
      listing: [top, child, deployed, batched].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
    })
    void useDiagram.getState().open(top.model)
  })

  const draw = (id = 'api'): string => renderToStaticMarkup(<ReactFlowProvider><OpensMarker id={id} corner /></ReactFlowProvider>)

  it('names the diagram it opens, with the count of its own open questions', () => {
    const html = draw()
    expect(html).toMatch(/aria-label="Open &quot;Payment API, inside&quot;(, \d+ open questions)?"/)
    expect(html).not.toMatch(/\d+L/)
  })

  /** Saves a system of these diagrams and opens `open` in it, the way in behind it, so a marker there is drawn as the app draws it. */
  async function openSystem(storage: StorageLike, diagrams: ReturnType<typeof stored>[], open: string, trail: { diagram: string; name: string; block: string | null }[] = [], shown?: ReturnType<typeof model>) {
    saveSaved(savedWith(diagrams, { systems: { s1: systemRecord('s1', 'Edge', 'top') }, open }), storage)
    useDiagrams.getState().adopt({
      id: open,
      name: diagrams.find((diagram) => diagram.id === open)?.name ?? open,
      viewport: null,
      trail,
      listing: diagrams.map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
    })
    await useDiagram.getState().open(shown ?? diagrams.find((diagram) => diagram.id === open)?.model ?? model([]))
  }

  it('says one open question, and not one open questions', async () => {
    // The inside asks one question, the load balancer's own: the mark on its block counts it in words.
    const storage = fakeStorage()
    useDiagramStorage(storage)
    const top = stored('top', 'Edge', [{ ...node('lb', 'loadBalancer'), opens: 'inside' }], { systemId: 's1' })
    const inside = { ...stored('inside', 'Inside', [], { systemId: 's1', parent: { diagramId: 'top', blockId: 'lb' } }), model: model([node('lb2', 'loadBalancer'), node('svc', 'service')], [edge('lb2', 'svc', { timeoutMs: 200 })]) }
    await openSystem(storage, [top, inside], 'top')

    const html = draw('lb')

    expect(html).toContain('aria-label="Open &quot;Inside&quot;, 1 open question"')
    expect(html).not.toContain('1 open questions')
  })

  /** A system whose inside is open, each level holding a block that stands for the top's block: one level above the inside, two above the deep. */
  async function standInWorld(storage: StorageLike, open: 'inside' | 'deep') {
    const standInOf = (id: string) => ({ ...node(id, 'service'), opens: 'top', standIn: { diagram: 'top', block: 'api' } })
    const top = stored('top', 'Edge', [{ ...node('api', 'service'), opens: 'inside' }], { systemId: 's1' })
    const inside = { ...stored('inside', 'Inside', [], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } }), model: model([{ ...node('api2', 'service'), opens: 'deep' }, standInOf('copy')]) }
    const deep = { ...stored('deep', 'Deep', [], { systemId: 's1', parent: { diagramId: 'inside', blockId: 'api2' } }), model: model([standInOf('copyDeep')]) }
    await openSystem(
      storage,
      [top, inside, deep],
      open,
      [{ diagram: 'top', name: 'Edge', block: null }, ...(open === 'deep' ? [{ diagram: 'inside', name: 'Inside', block: 'api' }] : [])],
      open === 'deep' ? deep.model : inside.model,
    )
  }

  it('a stand-in’s name and hover say how many levels above it is drawn in full, and nothing of what lies beneath', async () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    await standInWorld(storage, 'inside')

    const html = draw('copy')

    expect(html).toContain('aria-label="Go to the diagram where &quot;copy&quot; is drawn in full, &quot;Edge&quot;, 1 level above"')
    expect(html).toContain('title="Drawn in full in &quot;Edge&quot; · 1 level above"')
    // The reference goes up: the top’s own levels and questions are not spoken of as beneath it.
    expect(html).not.toContain('beneath')
    expect(html).not.toMatch(/\d+ open/)
  })

  it('counts two levels above from an inside of an inside', async () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    await standInWorld(storage, 'deep')

    const html = draw('copyDeep')

    expect(html).toContain('title="Drawn in full in &quot;Edge&quot; · 2 levels above"')
  })

  it('gives no level for a stand-in whose original is not on the way in', async () => {
    const storage = fakeStorage()
    useDiagramStorage(storage)
    await standInWorld(storage, 'inside')
    useDiagrams.setState({ trail: [] })

    const html = draw('copy')

    expect(html).toContain('aria-label="Go to the diagram where &quot;copy&quot; is drawn in full, &quot;Edge&quot;"')
    expect(html).toContain('title="Drawn in full in &quot;Edge&quot;"')
  })

  it('a views-only mark says it shows the views, and which state the card is in', () => {
    // batch has named views and no inside: its press asks for the card, not for the first view.
    const html = draw('batch')

    expect(html).toContain('aria-label="Show named views for &quot;batch&quot;"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
  })

  it('leaves no ordinary mark where the block opens nothing', () => {
    expect(renderToStaticMarkup(<ReactFlowProvider><OpensMarker id="nowhere" corner /></ReactFlowProvider>)).toBe('')
  })

  it('a second press on the block opens the child there is, and names one that has none', () => {
    const [block, group] = Object.values(import.meta.glob<string>(['./BlockNode.tsx', './GroupNode.tsx'], { eager: true, query: '?raw', import: 'default' }))
    // The way in is the one the marker takes, so a talk and a recording go the same road.
    const way = /const doublePress = \(\) => \{\s*if \(renaming\) return\s*if \(hasInside\) openFromMarker\(id\)\s*else if \(!viewOnly\) useUi\.getState\(\)\.setRenaming\(id\)\s*\}/
    expect(block).toMatch(way)
    expect(group).toMatch(way)
    expect(block).toMatch(/onDoubleClick=\{doublePress\}/)
    expect(group).toMatch(/onDoubleClick=\{doublePress\}/)
    // A second press never makes a child.
    expect(block).not.toMatch(/onDoubleClick[\s\S]{0,400}zoomIn/)
    expect(group).not.toMatch(/onDoubleClick[\s\S]{0,400}zoomIn/)
  })

  it('the buttons on the block keep their own second press', () => {
    const [block] = Object.values(import.meta.glob<string>(['./BlockNode.tsx'], { eager: true, query: '?raw', import: 'default' }))
    // The count of questions and the dot that adds a block are buttons of their own; a double press
    // on them must not open the diagram the block opens.
    expect(block).toMatch(/onDoubleClick=\{\(event\) => \{\s*\/\/ The badge's own second press[\s\S]{0,120}?event\.stopPropagation\(\)/)
    expect(block).toMatch(/const keepOwnDoublePress = \(event: MouseEvent<HTMLElement>\) => \{\s*event\.stopPropagation\(\)\s*\}/)
    expect(block).toMatch(/onDoubleClick=\{keepOwnDoublePress\}/)
  })

  it('can be pressed at any zoom: the room round it is its own, in screen pixels (style pin)', () => {
    const sheets = import.meta.glob<string>(['../tools.css', '../present.css', '../nodes.css'], { eager: true, query: '?raw', import: 'default' })
    const tools = sheets['../tools.css']!
    // The corner mark hangs on the bottom edge of the block, clear of the count of questions at the top corner.
    // Both steps grow with the mark's counter-scale, so at any zoom its top edge stays where it is at 100%
    // (12 units above the edge, in the room a block keeps below its words) and its drawn right edge stays
    // 12 units in from the block's right edge; at scale 1 they are the bottom: -9px and right: 12px they
    // always were.
    expect(tools).toMatch(
      /\.block > \.opens-marker-wrap[^{]*\{[^}]*bottom: calc\(1px - 10px \* var\(--mark-scale, 1\)\)/,
    )
    expect(tools).toMatch(
      /\.block > \.opens-marker-wrap[^{]*\{[^}]*right: max\(var\(--mark-aside, 0px\), calc\(2px \+ 10px \* var\(--mark-scale, 1\)\)\)/,
    )
    expect(tools).not.toMatch(/\.opens-marker--corner[^{]*\{[^}]*top: -9px/)
    // The room round it is on at every zoom, and on the screen never smaller than a hand's breadth,
    // nor smaller than the mark itself — and it reads the mark's own counter-scale, so the two
    // scales never multiply. Below 100% zoom the room is kept to 44 of the block's own units too,
    // so it does not reach into a block beside or beneath.
    expect(tools).toMatch(
      /\.opens-marker::before[^{]*\{[^}]*max\(100%, min\(calc\(24px \/ \(var\(--zoom, 1\) \* var\(--mark-scale, 1\)\)\), calc\(44px \/ var\(--mark-scale, 1\)\)\)\)/,
    )
    // The mark is drawn no taller or wider than its block allows, however far out the canvas is zoomed.
    expect(marker).toMatch(/markScaleWithin\(zoom, height \?\? Infinity, width \?\? Infinity\)/)
    expect(marker).toMatch(/'--mark-scale'/)
    // A locked block's chip keeps the bottom corner it always had, so the mark steps left of the
    // chip and the words keep the padding they already had — locking a marked block must not
    // re-wrap its words and change its size. The step grows with the mark's own counter-scale, so
    // the drawn mark keeps the same clearance from the chip at a far-out zoom.
    expect(tools).toMatch(
      /\.block--locked > \.opens-marker-wrap[^{]*\{[^}]*right: max\(var\(--mark-aside, 0px\), calc\(30px \+ 10px \* var\(--mark-scale, 1\)\)\)/,
    )
    expect(marker).toMatch(/className="opens-marker-wrap"[\s\S]{0,400}'--mark-scale'/)
    expect(tools).not.toMatch(/padding-right: 62px/)
    // The count of questions sits above the connection dot's room, which at low zoom reaches the
    // top corner: a press on the count opens the review, not quick-add.
    expect(sheets['../nodes.css']).toMatch(/\.block__badge \{[^}]*z-index: 1/)
    // The bottom-right resize handle of a selected block sits above the mark's room: pressing that
    // corner resizes instead of opening the diagram, however far out the canvas is zoomed. Only
    // that handle is raised — the count keeps its top corner and the other handles stay under.
    expect(sheets['../nodes.css']).toMatch(
      /\.block__resize-handle\.bottom\.right\.react-flow__resize-control\.handle[^{]*\{[^}]*z-index: 10/,
    )
    expect(sheets['../nodes.css']).not.toMatch(
      /\.block__resize-handle\.(?!bottom\.right\.)[^{]*\{[^}]*z-index/,
    )
    // On a coarse pointer the room round the mark reads its own scale too, so the two never multiply.
    expect(sheets['../present.css']).toMatch(/\.opens-marker::before[^{]*\{[^}]*calc\(44px \/ \(var\(--zoom, 1\) \* var\(--mark-scale, 1\)\)\)/)
    // A room that keeps its 44 on the screen swells in canvas units as the zoom falls; anchored to
    // the middle of the mark it would swallow the words beside it. The corner mark's room grows
    // from its own top-left corner, away from the block's words, and the count's room grows
    // upwards from its bottom edge — on coarse pointers as on fine ones, and never for a mark
    // that is not the corner one.
    expect(tools).toMatch(/\.opens-marker--corner::before[^{]*\{[^}]*top: 0/)
    expect(tools).toMatch(/\.opens-marker--corner::before[^{]*\{[^}]*left: 0/)
    expect(sheets['../present.css']).toMatch(/\.block__badge::before[^{]*\{[^}]*bottom: 0/)
    expect(sheets['../present.css']).toMatch(/\.opens-marker--corner::before[^{]*\{[^}]*top: 0/)
    expect(sheets['../present.css']).not.toMatch(/\.opens-marker::before[^{]*\{[^}]*top: 0/)
  })

  // The rest of the pointer asks for the card, which is the menu, with the inside first and then the
  // views that hang beside it (roadmap #199). A card drawn once holds its own stores, so the ask is
  // put in the store before the draw.
  it('the card says the inside first, then the views that hang beside it, and no diagram that is not kept', () => {
    useUi.setState({ peekBlock: 'api' })
    const html = draw()
    expect(html).toContain('Payment API, inside')
    expect(html.indexOf('Payment API, inside')).toBeLessThan(html.indexOf('Deployment'))
    // A view whose diagram is not in this browser is not offered.
    expect(html).not.toContain('Ghost view')
    useUi.setState({ peekBlock: null })
  })

  it('the card on a block whose only ways in are named views offers them, and no picture of an inside there is not', () => {
    useUi.setState({ peekBlock: 'batch' })
    const html = draw('batch')
    expect(html).toContain('Batch process')
    expect(html).toContain('Batch, in batches')
    expect(html).not.toContain('peek-card__picture')
    useUi.setState({ peekBlock: null })
  })

  it('the mark is drawn for a block whose only ways in are named views, and the draw condition says so on both nodes', () => {
    expect(draw('batch')).not.toBe('')
    const [block, group] = Object.values(import.meta.glob<string>(['./BlockNode.tsx', './GroupNode.tsx'], { eager: true, query: '?raw', import: 'default' }))
    expect(block).toMatch(/node\.opens !== undefined \|\| hasInside \|\| \(node\.views \?\? \[\]\)\.length > 0/)
    expect(group).toMatch(/\(!node\?\.views || node\.views\.length === 0\)/)
  })
})
