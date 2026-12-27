import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bundleText } from '../io/importExport.ts'
import type { StorageLike } from '../io/storage.ts'
import * as driveProviderMod from '../io/files/driveProvider.ts'
import { updateDriveFile } from '../io/files/googleDrive.ts'
import { fileOf, noteFile } from '../io/files/links.ts'
import { localFileProvider } from '../io/files/localFile.ts'
import { useProviders } from '../io/files/providers.ts'
import type { FileProvider, FileRef, Opened, Problem, Written } from '../io/files/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { fileWriteCurrent } from './diagramFiles.ts'
import { fileWriteOf } from './fileWrites.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

const downloadDiagramsSpy = vi.fn()

vi.mock('../io/importExport.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../io/importExport.ts')>()
  return {
    ...original,
    downloadDiagrams: (...args: Parameters<typeof original.downloadDiagrams>) => downloadDiagramsSpy(...args),
  }
})

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

type FakeProviderControls = {
  provider: FileProvider
  openMock: ReturnType<typeof vi.fn<() => Promise<Opened>>>
  saveMock: ReturnType<typeof vi.fn<(ref: FileRef, text: string, force?: boolean) => Promise<Written>>>
  saveAsMock: ReturnType<typeof vi.fn<(suggested: string, text: string) => Promise<Written>>>
}

function makeFakeProvider(id: 'local' | 'drive' | 'link' = 'local', label = 'this computer'): FakeProviderControls {
  const openMock = vi.fn<() => Promise<Opened>>(async () => ({ ok: false, problem: 'cancelled' }))
  const saveMock = vi.fn<(ref: FileRef, text: string, force?: boolean) => Promise<Written>>(async (ref) => ({ ok: true, ref }))
  const saveAsMock = vi.fn<(suggested: string, text: string) => Promise<Written>>(async (suggested) => ({
    ok: true,
    ref: { provider: id, id: 'saved-1', name: `${suggested}.json`, version: '1' },
  }))
  return {
    openMock,
    saveMock,
    saveAsMock,
    provider: {
      id,
      label,
      available: () => true,
      open: openMock,
      save: saveMock,
      saveAs: saveAsMock,
    },
  }
}

const now = () => useDiagrams.getState()
let storage: StorageLike
let local: FakeProviderControls

beforeEach(() => {
  downloadDiagramsSpy.mockReset().mockReturnValue(true)
  useUi.setState({ recoveryCopy: null })
  useUi.getState().clearToasts()
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useUndoStorage(fakeStorage())
  useDiagrams.setState(createDiagramsState(), true)
  local = makeFakeProvider('local', 'this computer')
  useProviders([local.provider])
})

afterEach(() => {
  useProviders(null)
})

describe('opening and saving diagrams through a file provider', () => {
  it('opens a file from a provider and links it', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    const text = `${JSON.stringify(model([node('svc1', 'service')]), null, 2)}\n`
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text })

    const opened = await now().openRemote('local')

    expect(opened).toBe(true)
    expect(now().name).toBe('orders')
    expect(now().file).toEqual(ref)
    expect(fileOf(now().id, storage)).toEqual(ref)
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
  })

  it('links the main diagram of a bundle', async () => {
    const ref: FileRef = { provider: 'local', id: 'f2', name: 'system.json', version: '200' }
    const detailModel = model([node('db1', 'database')])
    const mainModel = model([{ ...node('svc1', 'service'), opens: 'd-detail' }])
    const bundle = JSON.stringify({
      diagrams: [
        { id: 'd-main', name: 'Main system', model: mainModel },
        { id: 'd-detail', name: 'Detail view', model: detailModel },
      ],
    })
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: bundle })

    const opened = await now().openRemote('local')

    expect(opened).toBe(true)
    expect(now().listing).toHaveLength(2)
    const main = now().listing.find((d) => d.name === 'Main system')!
    const detail = now().listing.find((d) => d.name === 'Detail view')!
    expect(now().id).toBe(main.id)
    expect(now().file).toEqual(ref)
    expect(fileOf(main.id, storage)).toEqual(ref)
    expect(fileOf(detail.id, storage)).toBeNull()
  })

  it('an unreadable file changes nothing', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Existing')
    const existingRef: FileRef = { provider: 'local', id: 'kept', name: 'existing.json', version: '1' }
    noteFile(now().id, existingRef, storage)
    useDiagrams.setState({ file: existingRef })
    const beforeListing = now().listing

    const badRef: FileRef = { provider: 'local', id: 'bad', name: 'broken.json', version: '5' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref: badRef, text: '{ not json' })
    useUi.getState().clearToasts()

    const remoteOpened = await now().openRemote('local')
    const remoteToast = useUi.getState().toasts.at(-1)

    expect(remoteOpened).toBe(false)
    expect(now().listing).toEqual(beforeListing)
    expect(now().file).toEqual(existingRef)

    useUi.getState().clearToasts()
    await now().importFile(new File(['{ not json'], 'broken.json', { type: 'application/json' }))
    const fileToast = useUi.getState().toasts.at(-1)

    expect(remoteToast?.message).toBe(fileToast?.message)
    expect(remoteToast?.detail).toBe(fileToast?.detail)
  })

  it('keeps the open diagram and library intact after importing an unsupported version', async () => {
    const before = now()
    const openModel = useDiagram.getState().model
    const text = JSON.stringify({ ...model([node('future', 'service')]), version: 2 })
    await now().importFile(new File([text], 'future.json', { type: 'application/json' }))
    expect(now().id).toBe(before.id)
    expect(useDiagram.getState().model).toBe(openModel)
    expect(now().listing).toEqual(before.listing)
    expect(now().file).toEqual(before.file)
    expect(JSON.stringify(useUi.getState().toasts.at(-1))).toContain('unsupported diagram version 2')
  })

  describe.each(['drive', 'local'] as const)('%s save limit', (provider) => {
    it('accepts exactly 5 MiB and protects edits one byte over on create and overwrite', async () => {
      const target = makeFakeProvider(provider)
      useProviders([target.provider])
      await now().importModel(model([node('orders', 'service')]), 'Orders')
      const empty = useDiagram.getState().model
      const bytes = new Blob([JSON.stringify(empty, null, 2), '\n']).size
      const name = 'é' + 'x'.repeat(5 * 1024 * 1024 - bytes - 2)
      const sized = (suffix: string) => ({ ...empty, nodes: empty.nodes.map((n) => ({ ...n, name: n.name + name + suffix })) })
      useDiagram.setState({ model: sized('') })
      expect(await now().saveRemoteAs(provider)).toBe(true)
      expect(await now().save()).toBe(true)
      expect(new Blob([target.saveMock.mock.calls[0]![1]]).size).toBe(5242880)
      const original = now().file
      const edited = sized('!')
      useDiagram.setState({ model: edited })
      const history = useDiagram.getState().history
      expect(await now().saveRemoteAs(provider, { newFolder: 'Work' })).toBe(false)
      expect(target.saveAsMock).toHaveBeenCalledOnce()
      expect(useUi.getState().recoveryCopy?.blob.size).toBe(5242881)
      useUi.setState({ recoveryCopy: null })
      expect(await now().save(true)).toBe(false)
      expect(target.saveMock).toHaveBeenCalledOnce()
      expect(now().file).toEqual(original)
      expect(fileWriteCurrent(now().id, edited, storage)).toBe(false)
      expect(useDiagram.getState().history).toBe(history)
      expect(useDiagram.getState().model).toBe(edited)
      const copy = useUi.getState().recoveryCopy!
      expect(copy.filename).toBe('orders-recovery.json')
      expect(await copy.blob.text()).toBe(JSON.stringify(edited, null, 2) + '\n')
    })
  })

  it('reports an oversized unlinked download as unsaved', async () => {
    const original = await vi.importActual<typeof import('../io/importExport.ts')>('../io/importExport.ts')
    downloadDiagramsSpy.mockImplementationOnce(original.downloadDiagrams)
    await now().importModel(model([node('orders', 'service')]), 'Orders')
    useDiagram.setState({ model: model([node('orders', 'service', { description: 'x'.repeat(5242880) })]) })
    expect(await now().save()).toBe(false)
    expect(useUi.getState().recoveryCopy?.filename).toBe('orders-recovery.json')
  })

  it('saves to the linked file', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    const savedRef: FileRef = { ...ref, version: '250' }
    const diagramModel = model([node('svc1', 'service')])
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(diagramModel) })
    await now().openRemote('local')

    local.saveMock.mockResolvedValueOnce({ ok: true, ref: savedRef })
    useUi.getState().clearToasts()

    const ok = await now().save()

    expect(ok).toBe(true)
    expect(local.saveMock).toHaveBeenCalledOnce()
    const [calledRef, calledText, calledForce] = local.saveMock.mock.calls[0]!
    expect(calledRef).toEqual(ref)
    expect(calledText).toBe(bundleText([{ id: now().id, name: now().name, model: useDiagram.getState().model, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 0, systemId: '', parent: null }]))
    expect(calledForce).toBe(false)
    expect(now().file).toEqual(savedRef)
    expect(fileOf(now().id, storage)).toEqual(savedRef)
    expect(useUi.getState().toasts.at(-1)).toMatchObject({ tone: 'success', message: 'Saved to "orders.json" on this computer.' })
  })

  it('confirms the linked file as written only while what is kept is what the file was last told', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(model([node('svc1', 'service')])) })
    await now().openRemote('local')
    const id = now().id
    // What was opened is what the file carries: the write stands confirmed, and the marks are kept.
    expect(fileWriteOf(id, storage)).not.toBeNull()
    expect(fileWriteCurrent(id, useDiagram.getState().model, storage)).toBe(true)

    // An edit is not in the file, whether or not the browser has kept it yet: the autosave keeps
    // the diagram here and says nothing of the file.
    useDiagram.getState().addBlock('database', { x: 400, y: 100 })
    expect(fileWriteCurrent(id, useDiagram.getState().model, storage)).toBe(false)

    // The write goes out, and the file has what is on screen again.
    local.saveMock.mockResolvedValueOnce({ ok: true, ref: { ...ref, version: '150' } })
    expect(await now().save()).toBe(true)
    expect(fileWriteCurrent(id, useDiagram.getState().model, storage)).toBe(true)

    // A write that did not go out confirms nothing.
    useDiagram.getState().addBlock('queue', { x: 600, y: 100 })
    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'denied' })
    expect(await now().save()).toBe(false)
    expect(fileWriteCurrent(id, useDiagram.getState().model, storage)).toBe(false)
  })

  it('without a link, Ctrl+S still downloads', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')

    const ok = await now().save()

    expect(ok).toBe(true)
    expect(downloadDiagramsSpy).toHaveBeenCalledOnce()
    expect(local.saveMock).not.toHaveBeenCalled()
  })

  it('a conflict offers to save over it', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(model([node('svc1', 'service')])) })
    await now().openRemote('local')

    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'conflict' })
    useUi.getState().clearToasts()

    const first = await now().save()

    expect(first).toBe(false)
    const toast = useUi.getState().toasts.at(-1)
    expect(toast?.tone).toBe('error')
    expect(toast?.message).toBe('"orders.json" was changed on this computer after it was opened here.')
    expect(toast?.detail).toBe('Choose "Save to…" to keep both.')
    expect(toast?.action?.label).toBe('Save over it')

    const forcedRef: FileRef = { ...ref, version: '300' }
    local.saveMock.mockResolvedValueOnce({ ok: true, ref: forcedRef })
    toast?.action?.run()
    await vi.waitFor(() => expect(local.saveMock).toHaveBeenCalledTimes(2))

    expect(local.saveMock.mock.calls[1]![2]).toBe(true)
    expect(now().file).toEqual(forcedRef)
  })

  it('forgets the link when the file is gone', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(model([node('svc1', 'service')])) })
    await now().openRemote('local')

    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'gone' })
    useUi.getState().clearToasts()

    const ok = await now().save()

    expect(ok).toBe(false)
    expect(now().file).toBeNull()
    expect(fileOf(now().id, storage)).toBeNull()
    expect(useUi.getState().toasts.at(-1)).toMatchObject({
      tone: 'error',
      message: '"orders.json" is no longer on this computer, or this browser lost its way to it. Choose "Save to…" to keep the diagram there again.',
    })
  })

  it('removing a diagram forgets its file', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(model([node('svc1', 'service')])) })
    await now().openRemote('local')
    const id = now().id
    expect(fileOf(id, storage)).toEqual(ref)
    // The imported diagram hangs from a block of another system's overview, so it is one a removal can take.
    await now().importModel(model([node('top1', 'service')]), 'Shelf')
    const shelf = now().listing.find((diagram) => diagram.name === 'Shelf')!.id
    now().setChildBlock(id, shelf, 'top1')

    await now().remove(id)

    expect(fileOf(id, storage)).toBeNull()
    expect(now().file).toBeNull()
  })

  it('opening another diagram shows its own file and renaming keeps the link', async () => {
    const refA: FileRef = { provider: 'local', id: 'fa', name: 'alpha.json', version: '1' }
    const refB: FileRef = { provider: 'local', id: 'fb', name: 'beta.json', version: '2' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref: refA, text: JSON.stringify(model([node('a1', 'service')])) })
    await now().openRemote('local')
    const idA = now().id

    local.openMock.mockResolvedValueOnce({ ok: true, ref: refB, text: JSON.stringify(model([node('b1', 'database')])) })
    await now().openRemote('local')
    const idB = now().id
    expect(now().file).toEqual(refB)

    await now().open(idA)
    expect(now().file).toEqual(refA)

    now().rename('Alpha renamed')
    expect(now().file).toEqual(refA)
    expect(fileOf(idA, storage)).toEqual(refA)

    await now().open(idB)
    expect(now().file).toEqual(refB)
  })

  it('saves to a new remote file and handles denied, offline, and cancelled problems', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders API')
    const savedRef: FileRef = { provider: 'local', id: 'new-1', name: 'orders-api.json', version: '10' }
    local.saveAsMock.mockResolvedValueOnce({ ok: true, ref: savedRef })
    useUi.getState().clearToasts()

    expect(await now().saveRemoteAs('local')).toBe(true)
    expect(local.saveAsMock).toHaveBeenCalledWith('orders-api', expect.any(String))
    expect(now().file).toEqual(savedRef)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('Saved to "orders-api.json" on this computer.')

    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'denied' })
    useUi.getState().clearToasts()
    expect(await now().save()).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('this computer did not allow it. Nothing was saved there, and the diagram is still kept in this browser.')

    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'offline' })
    useUi.getState().clearToasts()
    expect(await now().save()).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('this computer could not be reached. The diagram is still kept in this browser.')

    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'unloaded' })
    useUi.getState().clearToasts()
    expect(await now().save()).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toContain('Reload the page and try again.')

    local.saveMock.mockResolvedValueOnce({ ok: false, problem: 'cancelled' })
    useUi.getState().clearToasts()
    expect(await now().save()).toBe(false)
    expect(useUi.getState().toasts).toEqual([])
  })

  it('says a save to the linked file that did not go out is only on this page, and offers a download: the browser keeps nothing for the next run', async () => {
    const link = makeFakeProvider('link', 'this computer')
    useProviders([link.provider])
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const ref: FileRef = { provider: 'link', id: '/p/orders.json', name: 'orders.json', version: 'sha256:old' }
    noteFile(now().id, ref, storage)
    useDiagrams.setState({ file: ref })
    const said: [Problem, string][] = [
      ['offline', 'this computer could not be reached.'],
      ['denied', 'this computer did not allow it.'],
      ['unknown', 'this computer could not save it.'],
    ]

    for (const [problem, words] of said) {
      link.saveMock.mockResolvedValueOnce({ ok: false, problem })
      useUi.getState().clearToasts()
      downloadDiagramsSpy.mockClear()

      expect(await now().save(), problem).toBe(false)

      const toast = useUi.getState().toasts.at(-1)
      expect(toast?.message, problem).toBe(`${words} Nothing was saved.`)
      // The next run of the command serves a new address, so what the browser keeps here cannot be opened from there: it is not promised.
      expect(toast?.detail, problem).not.toMatch(/kept in this browser/i)
      expect(toast?.detail, problem).toMatch(/download a copy/i)
      expect(toast?.action?.label, problem).toBe('Download a copy')
      toast?.action?.run()
      expect(downloadDiagramsSpy.mock.calls.at(-1)?.[1], problem).toBe('Orders')
    }
  })

  it('restores a linked file when adopt loads a diagram after reload', () => {
    const ref: FileRef = { provider: 'local', id: 'stale', name: 'orders.json', version: '10' }
    noteFile('d1', ref, storage)

    now().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })

    expect(now().file).toEqual(ref)
  })

  it('saves once more with the newer text when Ctrl+S arrives during an in-flight save, and shows one toast', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(model([node('svc1', 'service')])) })
    await now().openRemote('local')

    let releaseFirst!: (result: Written) => void
    const firstWrite = new Promise<Written>((resolve) => {
      releaseFirst = resolve
    })
    local.saveMock
      .mockImplementationOnce(() => firstWrite)
      .mockResolvedValueOnce({ ok: true, ref: { ...ref, version: '300' } })

    useUi.getState().clearToasts()
    const first = now().save()
    expect(local.saveMock).toHaveBeenCalledTimes(1)

    // Edit the diagram while the first save is still in flight, then press Ctrl+S again.
    useDiagram.getState().addBlock('database', { x: 400, y: 100 })
    const second = now().save()
    expect(await second).toBe(false)
    expect(local.saveMock).toHaveBeenCalledTimes(1)

    releaseFirst({ ok: true, ref: { ...ref, version: '200' } })
    expect(await first).toBe(true)

    expect(local.saveMock).toHaveBeenCalledTimes(2)
    const [, firstText] = local.saveMock.mock.calls[0]!
    const [secondRef, secondText] = local.saveMock.mock.calls[1]!
    expect(secondRef.version).toBe('200')
    expect(secondText).not.toBe(firstText)
    expect(JSON.parse(secondText).nodes).toHaveLength(2)
    expect(now().file?.version).toBe('300')
    const savedToasts = useUi.getState().toasts.filter((toast) => toast.tone === 'success')
    expect(savedToasts).toHaveLength(1)
    expect(savedToasts[0]?.message).toBe('Saved to "orders.json" on this computer.')
  })

  it('saves the whole bundle to its linked file when Ctrl+S is pressed inside an inner diagram', async () => {    const ref: FileRef = { provider: 'local', id: 'f-bundle', name: 'system.json', version: '10' }
    const detailModel = model([node('db1', 'database')])
    const mainModel = model([{ ...node('svc1', 'service'), opens: 'd-detail' }])
    const bundle = JSON.stringify({
      diagrams: [
        { id: 'd-main', name: 'Main system', model: mainModel },
        { id: 'd-detail', name: 'Detail view', model: detailModel },
      ],
    })
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: bundle })
    await now().openRemote('local')

    const mainId = now().id
    expect(await now().openFrom('svc1')).toBe(true)
    const innerId = now().id
    expect(innerId).not.toBe(mainId)
    expect(now().file).toEqual(ref)
    expect(fileOf(innerId, storage)).toBeNull()

    const updatedRef: FileRef = { ...ref, version: '20' }
    local.saveMock.mockResolvedValueOnce({ ok: true, ref: updatedRef })

    const ok = await now().save()

    expect(ok).toBe(true)
    expect(downloadDiagramsSpy).not.toHaveBeenCalled()
    expect(local.saveMock).toHaveBeenCalledOnce()
    const [calledRef, calledText] = local.saveMock.mock.calls[0]!
    expect(calledRef).toEqual(ref)
    const writtenBundle = JSON.parse(calledText) as { diagrams: Array<{ id: string; name: string }> }
    expect(writtenBundle.diagrams.map((d) => d.id)).toEqual([mainId, innerId])
    expect(fileOf(mainId, storage)).toEqual(updatedRef)
    expect(fileOf(innerId, storage)).toBeNull()
    expect(now().file).toEqual(updatedRef)
  })

  it('shows the denied pop-up toast when saving to Google Drive gets a null token, and warms Drive at start-up', async () => {
    const driveRef: FileRef = { provider: 'drive', id: 'd-file-1', name: 'orders.json', version: '3' }
    const drive: FileProvider = {
      id: 'drive',
      label: 'Google Drive',
      available: () => true,
      open: async () => ({ ok: true, ref: driveRef, text: JSON.stringify(model([node('svc1', 'service')])) }),
      save: (ref, text, force) => updateDriveFile({ fetch: vi.fn(), token: async () => null, renew: async () => null }, ref, text, force),
      saveAs: async () => ({ ok: false, problem: 'cancelled' }),
    }
    useProviders([local.provider, drive])

    await now().openRemote('drive')
    useUi.getState().clearToasts()

    expect(await now().save()).toBe(false)
    expect(useUi.getState().toasts.at(-1)).toMatchObject({
      tone: 'error',
      message: 'Google Drive did not allow it, or its sign-in window was blocked. Allow pop-ups for this page and save again. The diagram is still kept in this browser.',
    })

    const warmSpy = vi.spyOn(driveProviderMod, 'warmDrive').mockImplementation(() => undefined)
    try {
      now().adopt({ id: now().id, name: now().name, viewport: null, listing: now().listing })
      expect(warmSpy).toHaveBeenCalledOnce()
    } finally {
      warmSpy.mockRestore()
    }
  })

  it('keeps the file link and tells the user to check the account when Drive returns 404 (notFound)', async () => {
    const driveRef: FileRef = { provider: 'drive', id: 'd-file-404', name: 'orders.json', version: '5' }
    const drive: FileProvider = {
      id: 'drive',
      label: 'Google Drive',
      available: () => true,
      open: async () => ({ ok: true, ref: driveRef, text: JSON.stringify(model([node('svc1', 'service')])) }),
      save: (ref, text, force) =>
        updateDriveFile(
          {
            fetch: vi.fn(async () => new Response('not found', { status: 404 })),
            token: async () => 'tok-other-account',
            renew: async () => 'tok-other-account',
          },
          ref,
          text,
          force,
        ),
      saveAs: async () => ({ ok: false, problem: 'cancelled' }),
    }
    useProviders([local.provider, drive])

    await now().openRemote('drive')
    const id = now().id
    useUi.getState().clearToasts()

    expect(await now().save()).toBe(false)
    expect(fileOf(id, storage)).toEqual(driveRef)
    expect(now().file).toEqual(driveRef)
    expect(useUi.getState().toasts.at(-1)).toMatchObject({
      tone: 'error',
      message: '"orders.json" could not be found on Google Drive with the account signed in. Sign in with the account that has it, or choose "Save to Google Drive…" to keep a new copy there.',
    })
  })

  it('drops a stale local file ref after reload when a fresh localFileProvider no longer holds its handle', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const firstId = now().id
    await now().importModel(model([node('db1', 'database')]), 'Other')
    const staleRef: FileRef = { provider: 'local', id: 'lost-on-reload', name: 'orders.json', version: '1000' }
    noteFile(firstId, staleRef, storage)

    // Simulate a page reload: a fresh localFileProvider starts with an empty handle map.
    useProviders([localFileProvider({})])

    await now().open(firstId)

    expect(now().file).toBeNull()
    expect(fileOf(firstId, storage)).toBeNull()
  })

  it('uses open-specific wording when openRemote hits gone, notFound, or denied', async () => {
    local.openMock.mockResolvedValueOnce({ ok: false, problem: 'gone' })
    useUi.getState().clearToasts()
    expect(await now().openRemote('local')).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('That file is no longer on this computer, or could not be found with the account signed in.')

    local.openMock.mockResolvedValueOnce({ ok: false, problem: 'notFound' })
    useUi.getState().clearToasts()
    expect(await now().openRemote('local')).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('That file is no longer on this computer, or could not be found with the account signed in.')

    local.openMock.mockResolvedValueOnce({ ok: false, problem: 'denied' })
    useUi.getState().clearToasts()
    expect(await now().openRemote('local')).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('this computer did not allow it. Nothing was opened.')

    const blockedDrive: FileProvider = {
      id: 'drive',
      label: 'Google Drive',
      available: () => true,
      open: async () => ({ ok: false, problem: 'denied' }),
      save: async () => ({ ok: false, problem: 'denied' }),
      saveAs: async () => ({ ok: false, problem: 'denied' }),
    }
    useProviders([local.provider, blockedDrive])
    useUi.getState().clearToasts()
    expect(await now().openRemote('drive')).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe(
      'Google Drive did not allow it, or its sign-in window was blocked. Allow pop-ups for this page and open again. Nothing was opened.',
    )
  })

  it('downloads and shows an info toast while keeping the link when the linked provider is unavailable', async () => {
    const driveRef: FileRef = { provider: 'drive', id: 'd-file-unavail', name: 'orders.json', version: '2' }
    const unavailableSave = vi.fn<(ref: FileRef, text: string, force?: boolean) => Promise<Written>>(async () => ({ ok: false, problem: 'unknown' }))
    const unavailableDrive: FileProvider = {
      id: 'drive',
      label: 'Google Drive',
      available: () => false,
      open: async () => ({ ok: false, problem: 'unknown' }),
      save: unavailableSave,
      saveAs: async () => ({ ok: false, problem: 'unknown' }),
    }
    useProviders([local.provider, unavailableDrive])

    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const id = now().id
    noteFile(id, driveRef, storage)
    useDiagrams.setState({ file: driveRef })
    useUi.getState().clearToasts()

    expect(await now().save()).toBe(true)
    expect(downloadDiagramsSpy).toHaveBeenCalledOnce()
    expect(unavailableSave).not.toHaveBeenCalled()
    expect(fileOf(id, storage)).toEqual(driveRef)
    expect(now().file).toEqual(driveRef)
    expect(useUi.getState().toasts.at(-1)).toMatchObject({
      tone: 'info',
      message: 'Google Drive is not set up on this page, so the diagram was downloaded instead.',
    })
  })

  it('does not carry force from an in-flight Save over it onto a follow-up Ctrl+S', async () => {
    const ref: FileRef = { provider: 'local', id: 'f1', name: 'orders.json', version: '100' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref, text: JSON.stringify(model([node('svc1', 'service')])) })
    await now().openRemote('local')

    let releaseFirst!: (result: Written) => void
    const firstWrite = new Promise<Written>((resolve) => {
      releaseFirst = resolve
    })
    local.saveMock
      .mockImplementationOnce(() => firstWrite)
      .mockResolvedValueOnce({ ok: false, problem: 'conflict' })

    // First save is a forced overwrite ("Save over it"); a plain Ctrl+S arrives while it is in flight.
    const first = now().save(true)
    const second = now().save()
    expect(await second).toBe(false)

    releaseFirst({ ok: true, ref: { ...ref, version: '200' } })
    expect(await first).toBe(false)

    expect(local.saveMock).toHaveBeenCalledTimes(2)
    expect(local.saveMock.mock.calls[0]![2]).toBe(true)
    expect(local.saveMock.mock.calls[1]![2]).toBe(false)
  })

  it('shows a folder-permission message without pop-up advice when Drive returns forbidden, and forwards saveAs options', async () => {
    const saveAsSpy = vi.fn<FileProvider['saveAs']>(async () => ({ ok: false, problem: 'forbidden' }))
    const openSpy = vi.fn<FileProvider['open']>(async () => ({ ok: false, problem: 'forbidden' }))
    const drive: FileProvider = {
      id: 'drive',
      label: 'Google Drive',
      available: () => true,
      open: openSpy,
      save: async () => ({ ok: false, problem: 'forbidden' }),
      saveAs: saveAsSpy,
    }
    useProviders([local.provider, drive])
    await now().importModel(model([node('svc1', 'service')]), 'Orders API')

    useUi.getState().clearToasts()
    expect(await now().saveRemoteAs('drive', { pickFolder: true, filename: 'custom-orders', newFolder: 'Architecture' })).toBe(false)
    expect(saveAsSpy).toHaveBeenCalledWith('custom-orders', expect.any(String), { pickFolder: true, newFolder: 'Architecture' })
    const saveMsg = useUi.getState().toasts.at(-1)?.message ?? ''
    expect(saveMsg).toBe('Google Drive does not let this account save there. Choose a folder you can edit, or save to My Drive instead. The diagram is still kept in this browser.')
    expect(saveMsg).not.toContain('pop-up')

    useUi.getState().clearToasts()
    expect(await now().openRemote('drive')).toBe(false)
    const openMsg = useUi.getState().toasts.at(-1)?.message ?? ''
    expect(openMsg).toBe('Google Drive does not let this account open that file. Nothing was opened.')
    expect(openMsg).not.toContain('pop-up')

    // Overwriting a read-only linked file via Ctrl+S says the file cannot be changed and suggests saving a copy.
    const readOnlyRef: FileRef = { provider: 'drive', id: 'ro-1', name: 'shared.json', version: '1' }
    noteFile(now().id, readOnlyRef, storage)
    useDiagrams.setState({ file: readOnlyRef })
    useUi.getState().clearToasts()
    expect(await now().save()).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe(
      '"shared.json" on Google Drive cannot be changed by this account. Choose "Save to Google Drive…" to keep a copy of your own. The diagram is still kept in this browser.',
    )

    // Picking a folder instead of a file shows a plain message instead of silently doing nothing.
    openSpy.mockResolvedValueOnce({ ok: false, problem: 'folder' })
    useUi.getState().clearToasts()
    expect(await now().openRemote('drive')).toBe(false)
    expect(useUi.getState().toasts.at(-1)?.message).toBe(
      'That is a folder, not a diagram file. Open a .json diagram file instead. Nothing was opened.',
    )
  })

  it('tells the size bound when an open is refused for a file larger than 5 MiB', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    local.openMock.mockResolvedValueOnce({ ok: false, problem: 'large' })

    useUi.getState().clearToasts()
    expect(await now().openRemote('local')).toBe(false)

    expect(useUi.getState().toasts.at(-1)?.message).toBe('That file is larger than 5 MiB. Nothing was opened.')
  })

  it('does not link an incoming remote file to the current diagram when persistence is refused', async () => {
    await now().importModel(model([node('orig1', 'service')]), 'Original')
    const originalId = now().id
    const incomingRef: FileRef = { provider: 'local', id: 'incoming-1', name: 'incoming.json', version: '1' }
    local.openMock.mockResolvedValueOnce({ ok: true, ref: incomingRef, text: JSON.stringify(model([node('new1', 'service')])) })

    const realSetItem = storage.setItem.bind(storage)
    storage.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    useUi.getState().clearToasts()
    expect(await now().openRemote('local')).toBe(false)
    storage.setItem = realSetItem

    // Original diagram stays on screen, incoming file is never linked to it, and no success toast was shown.
    expect(now().id).toBe(originalId)
    expect(now().file).toBeNull()
    expect(fileOf(originalId, storage)).toBeNull()
    expect(useUi.getState().toasts.some((toast) => toast.tone === 'success')).toBe(false)
    // A subsequent save downloads instead of overwriting the unlinked incoming file.
    expect(await now().save()).toBe(true)
    expect(local.saveMock).not.toHaveBeenCalled()
  })
})
