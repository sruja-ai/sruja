import { describe, expect, it } from 'vitest'

/*
 * What the canvas draws beside the diagram, and how it answers to its own size and to the view being moved, is decided in a
 * component that needs a canvas to draw on, so no test can draw it. Its source is read instead, for what a person would
 * otherwise only find out on the screen.
 */

// Read at build time, so this test needs nothing from the file system.
const [canvas] = Object.values(import.meta.glob<string>('./Canvas.tsx', { eager: true, query: '?raw', import: 'default' }))
const [keys] = Object.values(import.meta.glob<string>('./keyboard.ts', { eager: true, query: '?raw', import: 'default' }))

describe('what the canvas draws beside the diagram', () => {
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
    expect(canvas).toMatch(/<Controls[^>]*fitViewOptions=\{fitOptions\}/)
  })
})

describe('the view of the whole diagram', () => {
  // Found by hand: the canvas's own Fit View button fitted with the canvas library's room, 5 per cent, where the 1 key leaves the
  // app's 80 pixels and more at the foot. So the button showed a diagram larger than the key did, under the play pill, and
  // behind the legend.
  it('is the same fit from the canvas\'s own button as from the 1 key', () => {
    expect(canvas).toMatch(/<Controls[^>]*fitViewOptions=\{fitOptions\}[^>]*onFitView=\{followWhole\}/)
  })

  it('goes on following the whole diagram until the view is moved by hand', () => {
    // A move made by code comes to the end of a move with no event of its own; a drag or a turn of the wheel brings one.
    expect(canvas).toMatch(/if \(event !== null\) leaveWhole\(\)/)
    expect(canvas).toMatch(/onZoomIn=\{leaveWhole\} onZoomOut=\{leaveWhole\}/)
  })

  it('is fitted again, whole, when the canvas changes size', () => {
    expect(canvas).toMatch(/new ResizeObserver/)
    expect(canvas).toMatch(/keepWhole\(flow, before, cameraTime\(250\)\)/)
  })

  it('follows again from the 1 key, which fits the whole diagram, and stops with the zoom keys', () => {
    // A line of comment may stand between the two.
    const then = /\s*(?:\/\/[^\n]*\n\s*)?/
    expect(keys).toMatch(new RegExp(`case '1':\\s*event\\.preventDefault\\(\\)${then.source}fitWhole\\(flow\\)`))
    expect(keys).toMatch(/function zoomBy\([\s\S]*?setViewFollows\(false\)/)
    expect(keys).toMatch(new RegExp(`case '0':\\s*event\\.preventDefault\\(\\)${then.source}useUi\\.getState\\(\\)\\.setViewFollows\\(false\\)`))
  })
})
