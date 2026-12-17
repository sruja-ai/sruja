import { describe, expect, it } from 'vitest'

// Core stands behind two sections of a sized block's form — its own and the numbers — so a key of the pack alone
// names two sections alike, and React says so every time the panel is drawn in a browser. A page drawn once hears
// no such word, and a key is not in the markup at all; so the naming of the sections is read from the source, as
// the canvas's other chrome is.
describe('the form of what is selected', () => {
  it('names each section of the form by the pack and the heading together', () => {
    const [block] = Object.values(import.meta.glob<string>('./BlockForm.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [link] = Object.values(import.meta.glob<string>('./LinkForm.tsx', { eager: true, query: '?raw', import: 'default' }))
    const panel = block! + link!

    expect(panel).not.toContain('key={section.packId}')
    expect(panel).toContain('key={sectionKeyOf(section)}')
  })
})
