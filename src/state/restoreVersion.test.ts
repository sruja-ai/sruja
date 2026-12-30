import { beforeEach, expect, it, vi } from 'vitest'
import { loadSaved, saveSaved } from '../io/storage.ts'
import { removeVersion, saveRestoreBackup, trimBackups } from '../io/localVersions.ts'
import type { LocalVersion } from '../io/localVersions.ts'
import { model, node, savedWith, stored } from '../testing/fixtures.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { noteLoaded, resetForTests } from './staleTab.ts'
import { useUi } from './ui.ts'
import { restoreVersion } from './restoreVersion.ts'

vi.mock('../io/localVersions.ts', () => ({ saveRestoreBackup: vi.fn(), trackVersions: vi.fn(), removeVersion: vi.fn(), trimBackups: vi.fn() }))
vi.mock('../io/storage.ts', async original => ({
  ...await original<typeof import('../io/storage.ts')>(), loadSaved: vi.fn(), saveSaved: vi.fn(),
}))

const base = model([node('orders', 'service')])
const past = model([{ ...node('orders', 'service'), name: 'Earlier' }])
const saved = savedWith([stored('d', 'Design', base.nodes)])
/** The row the backup writes. */
const backup: LocalVersion = { id: 'local:b6', at: 6, kind: 'backup', label: 'Before restore', model: base }

beforeEach(() => {
  resetForTests()
  noteLoaded(saved)
  useDiagram.setState({ model: base })
  useDiagrams.setState({ id: 'd' })
  useUi.setState({ toasts: [], timeline: true, viewOnly: false, presenting: null, staleTab: null, timelineVisits: {} })
  vi.mocked(saveSaved).mockReset().mockReturnValue(true)
  vi.mocked(loadSaved).mockReturnValue({ saved })
  vi.mocked(saveRestoreBackup).mockReset().mockResolvedValue(backup)
  vi.mocked(removeVersion).mockReset().mockResolvedValue([])
  vi.mocked(trimBackups).mockReset().mockResolvedValue([])
})

it('never applies the old copy if saving the backup fails', async () => {
  vi.mocked(saveRestoreBackup).mockRejectedValue(new Error('quota'))
  await expect(restoreVersion('d', base, past)).rejects.toThrow('backup')
  expect(useDiagram.getState().model).toBe(base)
})

it('keeps edits made while the backup is pending', async () => {
  const edit = model([node('new', 'service')])
  vi.mocked(saveRestoreBackup).mockImplementation(async () => {
    useDiagram.setState({ model: edit })
    return backup
  })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('changed')
  expect(useDiagram.getState().model).toBe(edit)
})

it('checks the active diagram again even if it uses the same model object', async () => {
  vi.mocked(saveRestoreBackup).mockImplementation(async () => {
    useDiagrams.setState({ id: 'different' })
    return backup
  })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('changed')
  expect(useDiagram.getState().model).toBe(base)
})

it('protects newer work in a second tab', async () => {
  vi.mocked(loadSaved).mockReturnValue({ saved: savedWith([stored('d', 'Design', [node('theirs', 'service')])]) })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('another tab')
  expect(saveRestoreBackup).not.toHaveBeenCalled()
})

it('blocks read-only edits and missing packs', async () => {
  useUi.setState({ viewOnly: true })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('access')
  useUi.setState({ viewOnly: false })
  await expect(restoreVersion('d', base, { ...past, packs: [{ id: 'not-installed' }] })).rejects.toThrow('missing')
  expect(saveRestoreBackup).not.toHaveBeenCalled()
})

it('refuses to repoint an external reference to a reused block ID', async () => {
  const ref = { ...node('ref', 'service'), standIn: { diagram: 'd', block: 'orders' } }
  vi.mocked(loadSaved).mockReturnValue({ saved: savedWith([...saved.diagrams, stored('other', 'Other', [ref])]) })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('linked')
  expect(saveRestoreBackup).not.toHaveBeenCalled()
})

it('cancels a pending restore when the dialog closes or the comparison changes', async () => {
  const attempt = new AbortController()
  vi.mocked(saveRestoreBackup).mockImplementation(async () => {
    attempt.abort()
    return backup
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

it('takes only its own backup out on library refusal, so no other version is lost', async () => {
  // Nothing is trimmed when the backup is written, so the one trace of a restore that did not happen is that
  // row. Removing it by id leaves a version saved meanwhile where it is.
  vi.mocked(saveSaved).mockReturnValueOnce(false)
  await expect(restoreVersion('d', base, past)).rejects.toThrow('Could not save the restored drawing')
  expect(saveRestoreBackup).toHaveBeenCalledWith('d', base)
  expect(removeVersion).toHaveBeenCalledTimes(1)
  expect(removeVersion).toHaveBeenCalledWith('d', 'local:b6')
  expect(trimBackups).not.toHaveBeenCalled()
  await restoreVersion('d', base, past)
  expect(useDiagram.getState().model).toEqual(past)
  // A restore that happened rotates the backups.
  expect(removeVersion).toHaveBeenCalledTimes(1)
  expect(trimBackups).toHaveBeenCalledWith('d')
})

it('removes nothing on refusal when the newest backup already held the drawing', async () => {
  // After a restore and an Undo the drawing is what the last backup holds, so the next attempt writes no
  // new row. A refusal must not take that existing backup, the one the toast promised, out.
  vi.mocked(saveRestoreBackup).mockResolvedValueOnce(undefined)
  vi.mocked(saveSaved).mockReturnValueOnce(false)
  await expect(restoreVersion('d', base, past)).rejects.toThrow('Could not save the restored drawing')
  expect(removeVersion).not.toHaveBeenCalled()
  expect(trimBackups).not.toHaveBeenCalled()
})

it('refuses a competing write that lands during the backup', async () => {
  vi.mocked(saveRestoreBackup).mockImplementationOnce(async () => {
    vi.mocked(loadSaved).mockReturnValue({ saved: savedWith([stored('d', 'Design', [node('other', 'service')])]) })
    return backup
  })
  await expect(restoreVersion('d', base, past)).rejects.toThrow('another tab')
  expect(saveSaved).not.toHaveBeenCalled()
  expect(useDiagram.getState().model).toBe(base)
  expect(removeVersion).toHaveBeenCalledWith('d', 'local:b6')
  expect(trimBackups).not.toHaveBeenCalled()
})
