import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import * as files from '../io/importExport.ts'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import { RecoveryCopyDialog } from './RecoveryCopyDialog.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

afterEach(() => {
  vi.restoreAllMocks()
  useUi.setState({ recoveryCopy: null })
})

it('lets the user cancel or download the original bytes without a second size check', async () => {
  const download = vi.spyOn(files, 'downloadBlob').mockImplementation(() => undefined)
  const panel = panelTest(() => renderToStaticMarkup(<RecoveryCopyDialog />))
  panel.reset()
  expect(panel.draw()).toBe('')
  const text = JSON.stringify({ title: 'é'.repeat(2621440) })
  files.diagramFile(text, 'Orders')
  expect(panel.draw()).toContain('5 MiB')
  expect(panel.click('Keep editing')).toBe('')
  expect(download).not.toHaveBeenCalled()
  files.diagramFile(text, 'Orders')
  panel.draw()
  expect(panel.click('Download recovery copy')).toBe('')
  expect(download).toHaveBeenCalledOnce()
  const [blob, filename] = download.mock.calls[0]!
  expect(filename).toBe('orders-recovery.json')
  expect(await blob.text()).toBe(text)
  panel.dispose()
})
