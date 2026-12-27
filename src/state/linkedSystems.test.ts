import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { designNotesOf } from '../io/designNotes.ts'
import { dossierMarkdown, dossierOf } from '../io/dossier.ts'
import { mermaidOf, svgOf } from '../io/exports.ts'
import type { ExportColours } from '../io/exports.ts'
import { bundleText, importDiagram } from '../io/importExport.ts'
import { shareFetchIs } from '../io/share.ts'
import { loadSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { linkedSystemOf } from '../model/linkedSystems.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { BEN, listedSystems } from '../testing/listedSystems.ts'
import { unpublishedChangesOf } from '../panels/unpublishedChanges.ts'
import { linkedSystemWords } from '../panels/linkedSystemWords.ts'
import { createDiagramsState, currentSystemId, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { useLinkedSystemNames } from './linkedSystemNames.ts'
import { openLinkedSystem } from './openLinkedSystem.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { useUndoStorage } from './undoKeeper.ts'

const LINK = 'link000000000001'
const TITLE = 'Checkout'
const TEAM = 'Payments'

/** Any colour does: the test reads the words of the picture. */
const COLOURS = new Proxy({}, { get: () => '#000000' }) as ExportColours

function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

let storage: StorageLike
let team: ReturnType<typeof listedSystems>
const names = () => useLinkedSystemNames.getState()
const words = () => linkedSystemWords(LINK, names(), true)
const linkOf = (block = 'svc1') => linkedSystemOf(useDiagram.getState().model, block)
const lastToast = () => useUi.getState().toasts.at(-1)
const checkUnlisted = async () => {
  await names().lookUp()
  await names().checkAccess(LINK)
}

beforeEach(async () => {
  storage = memoryStorage()
  useDiagramStorage(storage)
  useUndoStorage(memoryStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ toasts: [], overview: false })
  team = listedSystems()
  team.signIn(null)
  await names().lookUp()
  team.signIn(BEN)
  await useDiagrams.getState().importModel(model([node('svc1', 'service'), node('db1', 'database')]), 'Orders')
})
afterEach(() => {
  team.dispose()
  vi.unstubAllGlobals()
})

const link = () => useDiagram.getState().setLinkedSystem('svc1', LINK)

describe('what is saved and what leaves the app', () => {
  it('survives a save, an export with its import, a publish with its opening, and one step of undo and redo', async () => {
    link()
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)
    const saved = Object.values(loadSaved(storage).saved!.diagrams).find((one) => one.name === 'Orders')!
    expect(linkedSystemOf(saved.model, 'svc1')).toBe(LINK)
    for (const text of [bundleText([saved]), useDiagrams.getState().toTeamJson(false)]) {
      const read = await importDiagram(text)
      if (!read.ok) throw new Error(read.errors.join('; '))
      expect(linkedSystemOf(read.model, 'svc1')).toBe(LINK)
    }
    useDiagram.getState().undo()
    expect(linkOf()).toBeUndefined()
    useDiagram.getState().redo()
    expect(linkOf()).toBe(LINK)
  })

  it('leaves the link out of a share link and the copy to share, and says there are some', () => {
    const before = useDiagrams.getState().toShare()
    expect(useDiagrams.getState().shareHasLinkedSystems()).toBe(false)
    link()
    expect(useDiagrams.getState().shareHasLinkedSystems()).toBe(true)
    // The digest is of the text itself, so an equal one means that nothing of the link is in it.
    for (const evidence of [false, true]) expect(useDiagrams.getState().toShare(evidence)).toEqual(before)
  })

  it('never writes the name or the team, and draws and writes nothing of the link in a picture or a document', async () => {
    await team.list({ id: LINK, title: TITLE, owner: TEAM })
    link()
    await names().lookUp()
    expect(words()).toMatchObject({ title: TITLE, team: TEAM })
    const drawn = useDiagram.getState().model
    const kept = loadSaved(storage).saved!.diagrams
    expect(useDiagrams.getState().toTeamJson(true)).not.toMatch(/Checkout|Payments/)
    const pictures = [
      mermaidOf(drawn, [core]),
      svgOf(drawn, [core], { look: 'light', scale: 1, legend: true }, COLOURS),
      designNotesOf(drawn, [core], 'Orders'),
      dossierMarkdown(dossierOf(kept, kept[0]!.id, () => [core])),
    ]
    for (const text of pictures) expect(text).not.toMatch(/Checkout|Payments|link000000000001/)
  })

  it('says so when a file keeps the link, and offers a copy without it', () => {
    const files: string[] = []
    vi.stubGlobal('Blob', class extends Blob { constructor(parts: string[]) { super(parts); files.push(parts.join('')) } })
    vi.stubGlobal('document', { createElement: () => ({ click: () => undefined, remove: () => undefined }), body: { append: () => undefined } })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
    useDiagrams.getState().saveAs()
    expect(useUi.getState().toasts).toEqual([])
    link()
    useDiagrams.getState().saveAs()
    expect(files.at(-1)).toContain(LINK)
    expect(lastToast()?.message).toContain('keeps the links')
    lastToast()?.action?.run()
    expect(files).toHaveLength(3)
    expect(files.at(-1)).not.toContain(LINK)
    const url = 'https://tracker.example/private'
    useDiagram.getState().addExternalLink({ kind: 'diagram' }, { url, label: 'Private ticket' })
    useDiagrams.getState().saveAs()
    expect(lastToast()?.message).toContain('outside records and other teams')
    lastToast()?.action?.run()
    expect(files.at(-1)).not.toMatch(/tracker.example|Private ticket|link000000000001/)
    useDiagram.getState().setLinkedSystem('svc1', null)
    useDiagrams.getState().saveAs()
    expect(files.at(-1)).toContain(url)
    expect(lastToast()?.message).toContain('private addresses')
    expect(lastToast()?.message).not.toContain(url)
    const action = lastToast()!.action!
    action.run()
    expect(files).toHaveLength(7)
    expect(files.at(-1)).not.toMatch(/tracker.example|Private ticket/)
    useDiagrams.setState({ id: 'different' })
    action.run()
    expect(files).toHaveLength(7)
    expect(lastToast()?.message).toContain('original diagram')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('counts a new link as something to publish', () => {
    const diagramJson = useDiagrams.getState().toTeamJson(false)
    link()
    const kept = [{ ...loadSaved(storage).saved!.diagrams.find((one) => one.name === 'Orders')!, model: useDiagram.getState().model }]
    expect(unpublishedChangesOf({ diagramJson, includesEvidence: false }, kept)).toBe(1)
  })
})

describe('what the reader is told', () => {
  it('asks once for many blocks, and nothing when no block has a link', async () => {
    await team.list({ id: LINK, title: TITLE, owner: TEAM })
    const asked = vi.fn(team.service.request)
    shareFetchIs(asked)
    await names().lookUp()
    expect(asked).not.toHaveBeenCalled()
    link()
    await Promise.all([names().lookUp(), names().lookUp()])
    await names().lookUp()
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('says that a system the directory does not have can still be opened, without a name', async () => {
    await team.publish({ id: LINK, title: TITLE, owner: TEAM })
    link()
    await checkUnlisted()
    expect(words()).toEqual({ note: expect.stringContaining('You can still open it'), canOpen: true })
  })

  it('shows no name to someone without access, and says it cannot be opened', async () => {
    await team.list({ id: LINK, title: TITLE, owner: TEAM })
    link()
    await names().lookUp()
    team.service.signUp('eve', 'other.example')
    team.signIn({ uid: 'eve', email: 'eve@other.example', hd: 'other.example' })
    expect(JSON.stringify(names())).not.toMatch(/Checkout|Payments/)
    await checkUnlisted()
    expect(words()).toEqual({ note: expect.stringContaining('cannot be opened'), canOpen: false })
    team.signIn(null)
    expect(words()).toEqual({ note: 'Sign in to see which system this is.', canOpen: true })
  })

  it('says plainly when the service does not answer, keeps the link, and finds the name on another try', async () => {
    await team.list({ id: LINK, title: TITLE, owner: TEAM })
    shareFetchIs(async () => Promise.reject(new Error('offline')))
    link()
    await names().lookUp()
    expect(words()).toEqual({ note: expect.stringContaining('did not answer'), canOpen: false, canRetry: true })
    expect(linkOf()).toBe(LINK)
    shareFetchIs(team.service.request)
    await names().tryAgain()
    expect(words()).toMatchObject({ title: TITLE, canOpen: true })
  })
})

describe('opening the system', () => {
  it('opens a copy at its Overview once, however often it is pressed, and goes back to the block', async () => {
    await team.list({ id: LINK, title: TITLE, owner: TEAM })
    link()
    await names().lookUp()
    const mine = useDiagrams.getState().id
    const before = useDiagrams.getState().listing.length
    await Promise.all([openLinkedSystem(LINK, 'svc1'), openLinkedSystem(LINK, 'svc1')])
    expect(useDiagrams.getState()).toMatchObject({ name: TITLE })
    expect(useDiagrams.getState().listing.length).toBe(before + 2)
    expect(useUi.getState().overview).toBe(true)
    expect(lastToast()?.message).toContain('a copy of the published “Checkout”')

    lastToast()?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().id).toBe(mine))
    await vi.waitFor(() => expect(useUi.getState()).toMatchObject({ overview: false, selected: { nodes: ['svc1'] } }))
    expect(linkOf()).toBe(LINK)
  })

  it('goes to the copy already here, with its changes, and makes no other', async () => {
    vi.stubGlobal('localStorage', storage)
    await team.list({ id: LINK, title: TITLE, owner: TEAM, isNested: false })
    link()
    await names().lookUp()
    const mine = useDiagrams.getState().id
    await openLinkedSystem(LINK, 'svc1')
    const copy = useDiagrams.getState().id
    useDiagram.getState().addLayer()
    const edited = useDiagram.getState().model.layers
    expect(edited?.length).toBeGreaterThan(0)
    await useDiagrams.getState().open(mine)
    // A newer version changes nothing about what is kept here.
    await team.publish({ id: LINK, title: TITLE, owner: TEAM, isNested: false })
    const count = useDiagrams.getState().listing.length

    await openLinkedSystem(LINK, 'svc1')
    expect(useDiagrams.getState().id).toBe(copy)
    expect(useDiagram.getState().model.layers).toEqual(edited)
    expect(useDiagrams.getState().listing).toHaveLength(count)
    expect(useUi.getState().overview).toBe(true)
    expect(lastToast()?.message).toBe('This is the copy of “Checkout” you already have, from version 1.')
    expect(names().opening).toBeNull()

    // Once that copy is deleted, the published version is opened again.
    await useDiagrams.getState().deleteSystem(currentSystemId()!)
    expect(useDiagrams.getState().listing.map((one) => one.id)).not.toContain(copy)
    await useDiagrams.getState().open(mine)
    await openLinkedSystem(LINK, 'svc1')
    expect(lastToast()?.message).toContain('a copy of the published “Checkout”')
  })

  it('keeps the diagram on screen, says why and forgets the name when the link was stopped', async () => {
    await team.list({ id: LINK, title: TITLE, owner: TEAM })
    link()
    await names().lookUp()
    await team.stop(LINK)
    const mine = useDiagrams.getState().id
    await openLinkedSystem(LINK, 'svc1')
    await names().checkAccess(LINK)
    expect(useDiagrams.getState().id).toBe(mine)
    expect(lastToast()).toMatchObject({ tone: 'error', message: expect.stringContaining('opens nothing') })
    expect(words()).toEqual({ note: expect.stringContaining('was stopped or has run out'), canOpen: false })
  })
})

it('drops old directory metadata when an owner unlists a system during the same sign-in', async () => {
  await team.list({ id: LINK, title: TITLE, owner: TEAM })
  link()
  await names().lookUp()
  expect(names().names[LINK]?.version).toBe(1)
  await team.unlist(LINK)
  const refreshed = names().tryAgain()
  expect(words().title).toBeUndefined()
  await refreshed
  await names().checkAccess(LINK)
  expect(words().title).toBeUndefined()
  expect(words().canOpen).toBe(true)
  expect(linkOf()).toBe(LINK)
})

it('opens the selected nested service by ID on first visit and in the kept copy', async () => {
  vi.stubGlobal('localStorage', storage)
  await team.list({ id: LINK, title: TITLE, owner: TEAM })
  useDiagram.getState().setLinkedSystem('svc1', LINK, { diagram: 'in', block: 'b0' })
  const mine = useDiagrams.getState().id
  const shared = useDiagrams.getState().toShare(false)
  expect(JSON.stringify(shared)).not.toContain(LINK)
  for (const visit of [1, 2]) {
    await openLinkedSystem(LINK, 'svc1')
    expect(useDiagram.getState().model.nodes[0]?.name, String(visit)).toBe('Ledger')
    expect(useUi.getState().selected.nodes).toEqual(['b0'])
    lastToast()?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().id).toBe(mine))
  }
})

it('reports a missing service after opening either a fresh or a kept copy', async () => {
  vi.stubGlobal('localStorage', storage)
  await team.list({ id: LINK, title: TITLE })
  useDiagram.getState().setLinkedSystem('svc1', LINK, { diagram: 'removed', block: 'b0' })
  const mine = useDiagrams.getState().id
  for (const where of ['publication', 'copy']) {
    await openLinkedSystem(LINK, 'svc1')
    expect(useUi.getState().overview).toBe(true)
    expect(useUi.getState().toasts.some(item => item.message.includes('missing from this ' + where))).toBe(true)
    lastToast()?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().id).toBe(mine))
  }
})
