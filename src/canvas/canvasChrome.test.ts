import { describe, expect, it } from 'vitest'

/*
 * What the canvas draws beside the diagram is decided in a component that needs a canvas to draw on, so no test can
 * draw it. Its source is read instead, for the two things a person would otherwise only find out on the screen.
 */

// Read at build time, so this test needs nothing from the file system.
const [canvas] = Object.values(import.meta.glob<string>('./Canvas.tsx', { eager: true, query: '?raw', import: 'default' }))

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
})
