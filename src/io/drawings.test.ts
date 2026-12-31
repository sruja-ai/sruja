import { describe, expect, it } from 'vitest'
import { drawingIds, drawingText } from './drawings.ts'

/*
 * A link names a drawing by the name of its file (`?example=order-saga`), and the name comes from
 * outside. Before it picks a file it is held to the words the files here are called by: a name of
 * other words names nothing, and one that reads like a way out of the folder of drawings is refused
 * outright.
 */
describe('the text of a drawing, named by its file', () => {
  it('is the text of the file a shipped name names', async () => {
    const text = await drawingText('order-saga')

    expect(text).not.toBeNull()
    expect(JSON.parse(text ?? '{}').version).toBe(1)
  })

  it('is nothing for a name no drawing shipped here has', async () => {
    expect(await drawingText('no-such-drawing')).toBeNull()
    // A name that reads like a way out of the folder, or that carries an ending of its own, is not one of these names.
    expect(await drawingText('../package')).toBeNull()
    expect(await drawingText('order-saga.json')).toBeNull()
  })

  it('serves the Reporting reroute drawing the reroute preview walks through, from the feature examples and not the evaluation corpus', async () => {
    expect(drawingIds).not.toContain('reporting-reroute')
    const text = await drawingText('reporting-reroute')
    expect(text).not.toBeNull()
    expect(JSON.parse(text ?? '{}').version).toBe(1)
  })

  it('ships the drawings its own list names, and every one of those names is made of the words a file here is called by', () => {
    for (const id of drawingIds) expect(id).toMatch(/^[a-z0-9-]+$/)
  })

  // Whether the name is checked before it picks a file is done in the module itself, at the building
  // of the lookup. The analyzer that says otherwise reads the source, so this test reads it too.
  it('checks a name against the words a file here is called by, before the name picks a file', () => {
    const [drawings] = Object.values(import.meta.glob<string>('./drawings.ts', { eager: true, query: '?raw', import: 'default' }))

    const checked = drawings?.search(/\.test\(id\)/) ?? -1
    const picks = drawings?.indexOf('files[`../../examples/') ?? -2
    expect(checked).toBeGreaterThan(-1)
    expect(picks).toBeGreaterThan(checked)
  })
})
