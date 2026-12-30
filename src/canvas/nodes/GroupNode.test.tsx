import { describe, expect, it } from 'vitest'

/*
 * A group whose name stands over a group inside it lifts its name, as the GCP data lake's lake does over its raw zone. The
 * model says which groups those are (innerGroupUnderName, in groups.test.ts); the wiring here is read from the source, as the
 * canvas's other chrome is, and the three rules that do the lifting are pinned where they are written.
 */

// Read at build time, so this test needs nothing from the file system.
const [groupNode] = Object.values(import.meta.glob<string>('./GroupNode.tsx', { eager: true, query: '?raw', import: 'default' }))
const [nodes] = Object.values(import.meta.glob<string>('../nodes.css', { eager: true, query: '?raw', import: 'default' }))

describe('the name of a group that stands over a group inside it', () => {
  it('is marked from the model, by the group it is drawn for', () => {
    expect(groupNode).toMatch(/const titleTight = useDiagram\(\(state\) => innerGroupUnderName\(state\.model, id\)\)/)
    expect(groupNode).toMatch(/data-title-tight=\{titleTight \? 'true' : undefined\}/)
  })

  it('is lifted with its badge and its count, clear of the inner group\u2019s top edge (style pin)', () => {
    // The name's padding above is 4 rather than 7; the badge of its kind takes its line of 16 and no more, where it takes a
    // pixel over on each side elsewhere; and the count of blocks stands 4 under the top rather than 8.
    expect(nodes).toMatch(/\.group\[data-title-tight='true'\] \.group__title \{[^}]*padding-top: 4px;/)
    expect(nodes).toMatch(/\.group\[data-title-tight='true'\] \.group__kind \{[^}]*padding-top: 0;[^}]*padding-bottom: 0;/)
    expect(nodes).toMatch(/\.group\[data-title-tight='true'\] \.group__count \{[^}]*top: 4px;/)
  })
})
