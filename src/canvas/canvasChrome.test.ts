import { describe, expect, it } from 'vitest'

/*
 * What the canvas draws beside the diagram, and how it answers to its own size and to the view being moved, is decided in a
 * component that needs a canvas to draw on, so no test can draw it. Its source is read instead, for what a person would
 * otherwise only find out on the screen.
 */

// Read at build time, so this test needs nothing from the file system.
const [canvas] = Object.values(import.meta.glob<string>('./Canvas.tsx', { eager: true, query: '?raw', import: 'default' }))
// Where the end of a move of the view is handled, since the canvas kept it in a hook of its own.
const [keptView] = Object.values(import.meta.glob<string>('./useKeptView.ts', { eager: true, query: '?raw', import: 'default' }))
// Where the first fit of a drawing on arrival is made, for the same reason.
const [openingFit] = Object.values(import.meta.glob<string>('./useOpeningFit.ts', { eager: true, query: '?raw', import: 'default' }))
const [keys] = Object.values(import.meta.glob<string>('./keyboard.ts', { eager: true, query: '?raw', import: 'default' }))
const [app] = Object.values(import.meta.glob<string>(['../App.tsx'], { eager: true, query: '?raw', import: 'default' }))
const page = app ?? ''

describe('what the canvas draws beside the diagram', () => {
  it('names the page once, at the first level, for a screen reader, seen or not', () => {
    // The wordmark leaves the bar in a narrow window and the bar is put away in a talk, so the heading is its own, hidden.
    const headings = [...page.matchAll(/<h1 className="visually-hidden">(.*?)<\/h1>/g)].map((match) => match[1])
    expect(headings).toEqual(['Sruja'])
  })

  it('draws the list of a badge\u2019s questions over the canvas, and not while presenting', () => {
    // A talk shows the diagram and nothing else: no question is counted on a block or on a connection, so none is listed.
    expect(canvas).toMatch(/\{!presenting && <QuestionTip \/>\}/)
  })

  it('draws no dock of tools: a tool is chosen with its key, which the status line and the help sheet teach', () => {
    expect(canvas).not.toMatch(/<ToolDock/)
  })

  it('draws the small map only when it has been switched on', () => {
    // Switched off, it is not drawn at all, whatever is in the diagram.
    expect(canvas).toMatch(/miniMapShown && model\.nodes\.length > 0/)
  })

  // Found by hand: the canvas's own Fit View button fitted with the canvas library's room, 5 per cent, where the 1 key leaves the
  // app's 80 pixels and more at the foot. So the button showed a diagram larger than the key did, under the play pill, and
  // behind the legend.
  it('gives its own Fit View button the fit the app makes, the same as the 1 key', () => {
    expect(canvas).toMatch(/<Controls[^>]*fitViewOptions=\{fitButtonOptions\}/)
  })

  it('shows the partial diagram notice only when blocks lie outside the canvas and clears it when they fit', () => {
    // The notice is raised by the first fit, and put away again as the canvas resizes or a move of the view ends.
    expect(openingFit).toMatch(/if \(!diagramWhollyInView\(flow\)\) setFitAllShown\(true\)/)
    expect(canvas).toMatch(/setFitAllShown\(\(shown\) => \(shown && diagramWhollyInView\(flow\) \? false : shown\)\)/)
    expect(canvas).toMatch(/setFitAllShown\(\(shown\) => \(shown && diagramWhollyInView\(flow, next\) \? false : shown\)\)/)
  })
})

describe('the view of the whole diagram', () => {
  // Found by hand: the canvas's own Fit View button fitted with the canvas library's room, 5 per cent, where the 1 key leaves the
  // app's 80 pixels and more at the foot. So the button showed a diagram larger than the key did, under the play pill, and
  // behind the legend.
  it('is the same fit from the canvas\'s own button as from the 1 key', () => {
    expect(canvas).toMatch(/<Controls[^>]*fitViewOptions=\{fitButtonOptions\}[^>]*onFitView=\{followWhole\}/)
  })

  it('goes on following the whole diagram until the view is moved by hand', () => {
    // A move made by code comes to the end of a move with no event of its own; a drag or a turn of the wheel brings one.
    expect(canvas).toMatch(/useKeptView\(leaveWhole, onViewportChange\)/)
    expect(keptView).toMatch(/if \(event !== null\) leaveWhole\(\)/)
    expect(canvas).toMatch(/onZoomIn=\{leaveWhole\} onZoomOut=\{leaveWhole\}/)
  })

  it('is fitted again, whole, when the canvas changes size', () => {
    expect(canvas).toMatch(/new ResizeObserver/)
    expect(canvas).toMatch(/keepWhole\(flow, before, cameraTime\(250\)\)/)
  })

  // Found by measurement: the overview opened within about 200 ms of a turn of the wheel came back to the view from before
  // it, because a view was kept only as a move of it ended.
  it('is kept too when the canvas goes away before a move of it has ended, and only for the diagram the canvas was opened on', () => {
    expect(keptView).toMatch(/useDiagrams\.getState\(\)\.id !== openedOn\.current\) return/)
    // Whether the view goes on following the whole diagram is decided again as the canvas next mounts
    // (`followFromOpening`), so a move made by hand needs nothing more said for it here.
    expect(keptView).not.toMatch(/byHand/)
    expect(keptView).toMatch(/if \(kept !== null && kept\.x === last\.x && kept\.y === last\.y && kept\.zoom === last\.zoom\) return\s+given\.current\.onViewportChange\(last\)/)
  })

  // What makes that fix work is one call: every change of the view as it moves is remembered. Taken out, the fault is
  // back with every other test still green. The library reports a drag to its `onViewportChange` as it does a zoom,
  // which is what the smoke's held drag checks.
  it('is told of every change of the view as it moves, by a drag as by a zoom, and of the end of a move', () => {
    expect(canvas).toMatch(/onViewportChange=\{onViewChange\}/)
    expect(canvas).toMatch(/onMoveEnd=\{onMoveEnd\}/)
    expect(canvas).toMatch(/const onViewChange = useCallback\(\s*\(next: Viewport\) => \{\s+moving\(next\)/)
  })

  // Read in the canvas library's source: it removes only one of its listeners as the canvas unmounts, and goes on to
  // report the end of a move that had not ended, late. Kept then, the view is written into whichever diagram is open
  // at that moment, which may be another one. A canvas that has gone says nothing more.
  it('says nothing for a canvas that has gone, though the library reports the end of a move into it late', () => {
    expect(keptView).toMatch(/const live = useRef\(true\)/)
    // Set again on a mounting, as StrictMode mounts, unmounts and mounts once more in development.
    expect(keptView).toMatch(/live\.current = true\s+openedOn\.current = useDiagrams\.getState\(\)\.id/)
    expect(keptView).toMatch(/return \(\) => \{\s+live\.current = false\s+const last = move\.current/)
    expect(keptView).toMatch(/const moving = useCallback\(\s*\(next: Viewport\) => \{\s+if \(!live\.current\) return/)
    // The move is forgotten before the talk is asked about, so nothing of it is left standing when the talk ends.
    expect(keptView).toMatch(
      /const onMoveEnd = useCallback\(\s*\(event: MoveEvent, next: Viewport\) => \{\s+if \(!live\.current\) return\s+move\.current = null\s+if \(useUi\.getState\(\)\.presenting !== null\) return/,
    )
  })

  it('follows again from the 1 key, which fits the whole diagram, and stops with the zoom keys', () => {
    // A line of comment may stand between the two.
    const then = /\s*(?:\/\/[^\n]*\n\s*)?/
    expect(keys).toMatch(new RegExp(`case '1':\\s*event\\.preventDefault\\(\\)${then.source}fitWhole\\(flow\\)`))
    expect(keys).toMatch(/function zoomBy\([\s\S]*?setViewFollows\(false\)/)
    expect(keys).toMatch(new RegExp(`case '0':\\s*event\\.preventDefault\\(\\)${then.source}useUi\\.getState\\(\\)\\.setViewFollows\\(false\\)`))
  })
})

/*
 * The camera is the talk's while a talk is on: where it goes is neither kept as the diagram's view nor a move by hand, and when the
 * talk ends the view is put back. What it is put back to is `putViewBack` (focus.ts), which is run against a canvas of its own;
 * that it is asked for at all is decided here, where a canvas is needed, so the source is read for it.
 */
describe('the view while a talk is on, and after it', () => {
  const source = keptView ?? ''
  // The end of a move of the view, from where it is handled to where the view is kept.
  const endOfMove = source.slice(source.indexOf('const onMoveEnd'), source.indexOf('onViewportChange(next)'))

  it('keeps nothing of where the camera went, and does not take it for a move by hand', () => {
    // Found by hand: after a talk the diagram opened again, after a reload, on the step last shown.
    // The move is given up whole, before either: nothing is kept, and nothing ends the view following the whole diagram.
    expect(endOfMove).toMatch(/presenting[^\n]*return\s+if \(event !== null\) leaveWhole\(\)/)
  })

  it('is put back as the talk ends, and at no other time', () => {
    // In an effect that asks only whether a talk is on, so that it runs as one begins and as one ends, and for nothing else.
    expect(canvas).toMatch(/putViewBack\(flow,[^\n]*\n[\s\S]*?\}, \[presenting, flow\]\)/)
  })
})
