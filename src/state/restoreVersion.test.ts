import { beforeEach, expect, it, vi } from 'vitest'
import { loadSaved } from '../io/storage.ts'
import { saveVersion } from '../io/localVersions.ts'
import { model, node, savedWith, stored } from '../testing/fixtures.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { noteLoaded, resetForTests } from './staleTab.ts'
import { useUi } from './ui.ts'
import { restoreVersion } from './restoreVersion.ts'

vi.mock('../io/localVersions.ts', () => ({ saveVersion: vi.fn(), trackVersions: vi.fn() }))
vi.mock('../io/storage.ts', async original => ({
  ...await original<typeof import('../io/storage.ts')>(), loadSaved: vi.fn(),
}))

const base = model([node('orders', 'service')])
const past = model([{ ...node('orders', 'service'), name: 'Earlier' }])
const saved = savedWith([stored('d', 'Design', base.nodes)])

beforeEach(() => {
  resetForTests()
  noteLoaded(saved)
  useDiagram.setState({ model: base })
  useDiagrams.setState({ id: 'd' })
  useUi.setState({ timeline: true, viewOnly: false, presenting: null, staleTab: null, timelineVisits: {} })
  vi.mocked(loadSaved).mockReturnValue({ saved })
  vi.mocked(saveVersion).mockReset().mockResolvedValue([])
})

it('never applies the old copy if saving the backup fails', async () => {
  vi.mocked(saveVersion).mockRejectedValue(new Error('quota'))
  await expect(restoreVersion('d', base, past)).rejects.toThrow('backup')
  expect(useDiagram.getState().model).toBe(base)
})

it('keeps edits made while the backup is pending', async () => {
  const edit = model([node('new', 'service')])
  vi.mocked(saveVersion).mockImplementation(async () => {
    useDiagram.setState({ model: edit })
    return []
  })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('changed')
  expect(useDiagram.getState().model).toBe(edit)
})

it('checks the active diagram again even if it uses the same model object', async () => {
  vi.mocked(saveVersion).mockImplementation(async () => {
    useDiagrams.setState({ id: 'different' })
    return []
  })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('changed')
  expect(useDiagram.getState().model).toBe(base)
})

it('protects newer work in a second tab', async () => {
  vi.mocked(loadSaved).mockReturnValue({ saved: savedWith([stored('d', 'Design', [node('theirs', 'service')])]) })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('another tab')
  expect(saveVersion).not.toHaveBeenCalled()
})

it('blocks read-only edits and missing packs', async () => {
  useUi.setState({ viewOnly: true })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('access')
  useUi.setState({ viewOnly: false })
  await expect(restoreVersion('d', base, { ...past, packs: [{ id: 'not-installed' }] })).rejects.toThrow('missing')
  expect(saveVersion).not.toHaveBeenCalled()
})

it('refuses to repoint an external reference to a reused block ID', async () => {
  const ref = { ...node('ref', 'service'), standIn: { diagram: 'd', block: 'orders' } }
  vi.mocked(loadSaved).mockReturnValue({ saved: savedWith([...saved.diagrams, stored('other', 'Other', [ref])]) })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('linked')
  expect(saveVersion).not.toHaveBeenCalled()
})

it('cancels a pending restore when the dialog closes or the comparison changes', async () => {
  const attempt = new AbortController()
  vi.mocked(saveVersion).mockImplementation(async () => {
    attempt.abort()
    return []
  })
  await expect(restoreVersion('d', base, past, attempt.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(useDiagram.getState().model).toBe(base)
})
