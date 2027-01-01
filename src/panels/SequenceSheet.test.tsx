import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Flow } from '../model/types.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { SequenceSheet } from './SequenceSheet.tsx'

/**
 * The scenario drawn as lifelines, in a sheet of its own: the picture, the Mermaid for anything that
 * draws it, and the ways to keep either. Nothing here writes to the file (spec 12).
 */

const drawing = () =>
  model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'svc-db')])

const scenario = (): Flow => ({
  id: 'flow1',
  name: 'A request',
  steps: [
    { id: 's1', type: 'intro', caption: 'Someone arrives.' },
    { id: 's2', type: 'message', caption: 'The service asks for the record.', edge: 'svc-db' },
  ],
})

describe('the sheet that shows a scenario as a sequence', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ flowId: 'flow1', stepId: null, recording: false, toasts: [] })
  })

  it('is not on show until it is asked for', () => {
    useUi.setState({ sequencing: false })

    expect(renderToStaticMarkup(<SequenceSheet />)).toBe('')
  })

  it('names the scenario it is drawn from, and draws its lifelines', () => {
    useDiagram.setState({ model: { ...drawing(), flows: [scenario()] } })
    useUi.setState({ sequencing: true })

    const said = renderToStaticMarkup(<SequenceSheet />)

    expect(said).toContain('A request')
    expect(said).toContain('data:image/svg+xml')
    expect(said).toMatch(/<details class="dialog__details"><summary>Mermaid source<\/summary>[\s\S]*sequenceDiagram[\s\S]*<\/details>/)
  })

  it('offers the Mermaid to copy and the picture to keep', () => {
    useDiagram.setState({ model: { ...drawing(), flows: [scenario()] } })
    useUi.setState({ sequencing: true })

    const said = renderToStaticMarkup(<SequenceSheet />)

    expect(said).toContain('Copy')
    expect(said).toContain('Download .mmd')
    expect(said).toContain('Download .svg')
    expect(said).toContain('Download .png')
  })

  it('says so when the scenario has no steps to draw', () => {
    useDiagram.setState({ model: { ...drawing(), flows: [{ id: 'flow1', name: 'Empty', steps: [] }] } })
    useUi.setState({ sequencing: true })

    expect(renderToStaticMarkup(<SequenceSheet />)).toContain('Nothing recorded yet')
  })

  it('says so when the scenario it was opened for is gone', () => {
    useDiagram.setState({ model: { ...drawing(), flows: [] } })
    useUi.setState({ sequencing: true })

    expect(renderToStaticMarkup(<SequenceSheet />)).toContain('no scenario open')
  })
})
