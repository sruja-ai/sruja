import { beforeEach, expect, it, vi } from 'vitest'
import { loadSaved, saveSaved } from '../io/storage.ts'
import { localVersions, restoreVersions, saveVersion } from '../io/localVersions.ts'
import type { LocalVersion } from '../io/localVersions.ts'
import { model, node, savedWith, stored } from '../testing/fixtures.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { noteLoaded, resetForTests } from './staleTab.ts'
import { useUi } from './ui.ts'
import { restoreVersion } from './restoreVersion.ts'

vi.mock('../io/localVersions.ts', () => ({ saveVersion: vi.fn(), trackVersions: vi.fn(), localVersions: vi.fn(), restoreVersions: vi.fn() }))
vi.mock('../io/storage.ts', async original => ({
  ...await original<typeof import('../io/storage.ts')>(), loadSaved: vi.fn(), saveSaved: vi.fn(),
}))

const base = model([node('orders', 'service')])
const past = model([{ ...node('orders', 'service'), name: 'Earlier' }])
const saved = savedWith([stored('d', 'Design', base.nodes)])
/** Five restore backups, the most a diagram keeps, newest first. The backup a sixth restore writes trims the first. */
const fiveBackups: LocalVersion[] = [5, 4, 3, 2, 1].map(n => ({ id: `local:b${n}`, at: n, kind: 'backup', label: 'Before restore', model: model([node(`b${n}`, 'service')]) }))

beforeEach(() => {
  resetForTests()
  noteLoaded(saved)
  useDiagram.setState({ model: base })
  useDiagrams.setState({ id: 'd' })
  useUi.setState({ toasts: [], timeline: true, viewOnly: false, presenting: null, staleTab: null, timelineVisits: {} })
  vi.mocked(saveSaved).mockReset().mockReturnValue(true)
  vi.mocked(loadSaved).mockReturnValue({ saved })
  vi.mocked(saveVersion).mockReset().mockResolvedValue([])
  vi.mocked(localVersions).mockReset().mockResolvedValue(fiveBackups)
  vi.mocked(restoreVersions).mockReset().mockResolvedValue([])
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

it('keeps the canvas and Undo untouched on library refusal, then saves the selected copy before success', async () => {
  const history = useDiagram.getState().history
  vi.mocked(saveSaved).mockReturnValueOnce(false)
  await expect(restoreVersion('d', base, past)).rejects.toThrow('Could not save the restored drawing')
  expect(useDiagram.getState().model).toBe(base)
  expect(useDiagram.getState().history).toBe(history)
  expect(useUi.getState().timeline).toBe(true)
  expect(useUi.getState().toasts).toHaveLength(0)
  vi.mocked(saveSaved).mockImplementationOnce(candidate => {
    expect(candidate.open).toBe('d')
    expect(candidate.diagrams[0]?.model).toEqual(past)
    expect(useDiagram.getState().model).toBe(base)
    return true
  })
  await restoreVersion('d', base, past)
  expect(saveSaved).toHaveBeenCalledTimes(2)
  expect(useDiagram.getState().model).toEqual(past)
  expect(useUi.getState().timeline).toBe(false)
  expect(useUi.getState().toasts.at(-1)?.message).toContain('Version restored locally')
})

it('puts the versions back on library refusal, so the backup the restore trimmed survives', async () => {
  // The backup is written before the library, and withVersion keeps five: the oldest goes, though it may be
  // the version the person chose. A refused write undoes that.
  vi.mocked(saveSaved).mockReturnValueOnce(false)
  await expect(restoreVersion('d', base, past)).rejects.toThrow('Could not save the restored drawing')
  expect(localVersions).toHaveBeenCalledWith('d')
  expect(saveVersion).toHaveBeenCalledWith('d', base, 'backup')
  expect(restoreVersions).toHaveBeenCalledTimes(1)
  expect(restoreVersions).toHaveBeenCalledWith('d', fiveBackups)
  await restoreVersion('d', base, past)
  expect(useDiagram.getState().model).toEqual(past)
  // A restore that succeeds keeps the list its backup wrote.
  expect(restoreVersions).toHaveBeenCalledTimes(1)
})

it('refuses a competing write that lands during the backup', async () => {
  vi.mocked(saveVersion).mockImplementationOnce(async () => {
    vi.mocked(loadSaved).mockReturnValue({ saved: savedWith([stored('d', 'Design', [node('other', 'service')])]) })
    return []
  })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('another tab')
  expect(saveSaved).not.toHaveBeenCalled()
  expect(useDiagram.getState().model).toBe(base)
  expect(restoreVersions).toHaveBeenCalledWith('d', fiveBackups)
})
