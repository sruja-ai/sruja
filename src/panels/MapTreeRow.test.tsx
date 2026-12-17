import { describe, expect, it } from 'vitest'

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
