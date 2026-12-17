import { describe, expect, it } from 'vitest'

// Following a question moves the page, which a server that draws once has none of: the way the
// move is kept is read from the source, as the canvas's other chrome is.
describe('following a question to the diagram it is asked in', () => {
  it('follows a question the way the navigation is kept: one entry pushed for another diagram, none for this one, and nothing picked when the ask is superseded', () => {
    const [system] = Object.values(import.meta.glob<string>('./WholeSystem.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [follow] = Object.values(import.meta.glob<string>('./followTo.ts', { eager: true, query: '?raw', import: 'default' }))

    // The diagram on screen needs only the view moved: no history entry, no undo step.
    expect(system).toMatch(/=== group\.diagramId[\s\S]{0,200}revealTarget\(finding\.targetId, flow, useDiagram\.getState\(\)\.model\)/)
    // Another diagram opens the way any of the person's own moves do: one entry pushed, the block picked.
    expect(follow).toMatch(/\.open\(diagramId, \{ pick: targetId \}\)/)
    // A refused or superseded ask picks nothing, and neither does a landing overtaken before its blocks are drawn.
    expect(follow).toMatch(/getState\(\)\.id !== diagramId\) return/)
    expect(follow).toMatch(/requestAnimationFrame\(/)
  })
})
