import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { DriveSaveDialog } from './DriveSaveDialog.tsx'

beforeEach(() => {
  useDiagrams.setState(createDiagramsState(), true)
})

describe('the Save to Google Drive dialog', () => {
  it('offers both saving to My Drive and choosing a folder, with editable file and optional new folder names', () => {
    useDiagrams.setState({ name: 'Orders API' })

    const html = renderToStaticMarkup(<DriveSaveDialog onClose={() => undefined} />)

    expect(html).toContain('id="drive-save-name"')
    expect(html).toContain('value="orders-api.json"')
    expect(html).toContain('id="drive-save-folder"')
    expect(html).toContain('Save to My Drive')
    expect(html).toContain('Choose a folder…')
    expect(html).toContain('Cancel')
  })
})
