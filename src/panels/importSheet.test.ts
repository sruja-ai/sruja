import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { createDiagramsState, diagramsKept, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useUndoStorage } from '../state/undoKeeper.ts'
import { importDestination, openDiagramFile, submitImported } from './importSheet.ts'

/* What the sheet that imports a system that exists already asks of the rest of the app. */

const FLOWCHART = ['flowchart LR', '  gate[API gateway]', '  db[Orders DB]', '  gate --> db'].join('\n')
const COMPOSE = 'services:\n  web:\n    image: nginx\n'

const standIn = () => {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}

/** A first visit: one blank system nobody has named, which a drawing opened now takes the place of. */
async function blankVisit(): Promise<void> {
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.getState().adopt({ id: 'blank', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
  await useDiagram.getState().open(model([]))
}

const fileOf = (text: string, name = 'orders.json') => new File([text], name, { type: 'application/json' })
const saidOverThePage = () => useUi.getState().toasts.map((toast) => toast.message)
const blocksOnScreen = () => useDiagram.getState().model.nodes.map(({ name }) => name)

let page: EventTarget & { querySelector: (selector: string) => { focus: ReturnType<typeof vi.fn> } | null }
/** The focus the drawing was given, once something was opened. */
let focused: ReturnType<typeof vi.fn>

beforeEach(() => {
  useDiagramStorage(standIn())
  useUndoStorage(standIn())
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ toasts: [], importing: true })
  // The opening of a file listens for typing on the page, plays its move on the drawing, and hands the focus on to it.
  focused = vi.fn()
  page = Object.assign(new EventTarget(), {
    querySelector: (selector: string) => (selector === '.app__canvas' ? { focus: focused, classList: { add: () => undefined, remove: () => undefined } } : null),
    documentElement: { style: { setProperty: () => undefined } },
  })
  vi.stubGlobal('document', page)
})

afterEach(() => vi.unstubAllGlobals())

/** Lets the moment pass in which what opened hands the focus on. */
const focusSettled = () => new Promise((done) => setTimeout(done, 5))

describe('where a system brought in is kept', () => {
  it('is said before anything is chosen: beside a blank system for a file, in place of it for a flowchart or a deployed file', async () => {
    await blankVisit()

    expect(importDestination('file')).toBe('It opens beside this blank system. Both are kept in this browser.')
    expect(importDestination('mermaid')).toBe('It takes the place of this blank system, which has nothing in it. Your other diagrams are not changed.')
    expect(importDestination('deployed')).toBe(importDestination('mermaid'))
  })

  it('is beside the rest, with nothing drawn changed, once the system on screen has a block', async () => {
    await useDiagrams.getState().importModel(model([node('api', 'service')]), 'Checkout')

    for (const source of ['file', 'mermaid', 'deployed'] as const) {
      expect(importDestination(source)).toBe('It opens beside the systems kept in this browser. Nothing you have drawn is changed.')
    }
  })
})

describe('a Sruja diagram file chosen in the sheet', () => {
  it('previews known and missing evidence without opening or saving anything', async () => {
    await blankVisit()
    const before = useDiagrams.getState()
    const draft = model([node('a', 'service', { owner: 'Shop' }), node('b', 'service'), node('c', 'database')], [
      edge('a', 'b', { retries: 0, timeoutMs: 4000 }), edge('b', 'c'),
    ])
    const show = vi.fn<(lines: string[]) => void>()
    await openDiagramFile(fileOf(JSON.stringify(draft)), show)
    expect(show).toHaveBeenCalledOnce()
    const preview = show.mock.calls[0]?.[0].join(' ')
    expect(preview).toContain('Owner Shop')
    expect(preview).toContain('Owner unknown')
    expect(preview).toContain('Retries 0 · Timeout 4000 ms')
    expect(preview).toContain('Retries unknown · Timeout unknown')
    expect(useDiagrams.getState()).toBe(before)
    expect(blocksOnScreen()).toEqual([])
  })

  it('explains how to correct write without guessing the intended interaction', async () => {
    await blankVisit()
    const draft = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', { interaction: 'write' })])
    const show = vi.fn<(lines: string[]) => void>()
    const result = await openDiagramFile(fileOf(JSON.stringify(draft)), show)
    expect(show).not.toHaveBeenCalled()
    expect(result).toMatchObject({ opened: false, refusal: { detail: expect.stringContaining('Choose "writes" for a database write or "call" for a service request.') } })
    expect(blocksOnScreen()).toEqual([])
  })

  it('opens beside what is kept, the way the Library opens one, and says nothing over the page', async () => {
    await blankVisit()
    const blankId = useDiagrams.getState().id

    const opened = await openDiagramFile(fileOf(JSON.stringify(model([node('web', 'service')]))))

    expect(opened).toEqual({ opened: true })
    expect(blocksOnScreen()).toEqual(['web'])
    // The blank system is still there: a file never takes the place of anything.
    expect(diagramsKept().map((diagram) => diagram.id)).toContain(blankId)
    expect(saidOverThePage().join()).toContain('Opened "orders.json": 1 block, 0 connections.')
    // The button that started it is gone with the empty canvas, so the focus goes to the drawing.
    await focusSettled()
    expect(focused).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('that is not a diagram is refused to the sheet with the reasons: nothing kept changes, and nothing is said over the page', async () => {
    await blankVisit()
    const keptBefore = useDiagrams.getState().listing
    const idBefore = useDiagrams.getState().id
    await useDiagram.getState().open(model([]))

    const opened = await openDiagramFile(fileOf('{ not json'))

    expect(opened).toEqual({ opened: false, refusal: { message: '"orders.json" is not a Sruja diagram. Nothing was changed.', detail: 'This file is not valid JSON.' } })
    expect(useDiagrams.getState().listing).toEqual(keptBefore)
    expect(useDiagrams.getState().id).toBe(idBefore)
    expect(blocksOnScreen()).toEqual([])
    expect(saidOverThePage()).toEqual([])
    await focusSettled()
    expect(focused).not.toHaveBeenCalled()
  })

  it('that cannot be read in this browser is refused to the sheet', async () => {
    const file = fileOf('{}')
    file.text = async () => {
      throw new Error('not readable')
    }

    const opened = await openDiagramFile(file)

    expect(opened).toEqual({ opened: false, refusal: { message: '"orders.json" could not be read in this browser.' } })
    expect(saidOverThePage()).toEqual([])
  })

  it('that is over the 5 MiB bound is refused to the sheet before it is read, previewed or not', async () => {
    const file = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'orders.json', { type: 'application/json' })
    const read = vi.spyOn(file, 'text')

    const previewed = await openDiagramFile(file, vi.fn<(lines: string[]) => void>())
    expect(previewed).toEqual({ opened: false, refusal: { message: '"orders.json" is larger than 5 MiB.', detail: 'Open a smaller diagram.' } })

    const opened = await openDiagramFile(file)
    expect(opened).toEqual({ opened: false, refusal: { message: '"orders.json" is larger than 5 MiB.', detail: 'Open a smaller diagram.' } })

    expect(read).not.toHaveBeenCalled()
    expect(useUi.getState().importing).toBe(true)
    expect(saidOverThePage()).toEqual([])
  })

  it('keeps edits made during the initial file read and explains how to retry in the sheet', async () => {
    await blankVisit()
    const file = fileOf(JSON.stringify(model([node('web', 'service')])))
    const opening = openDiagramFile(file)
    page.dispatchEvent(new Event('input'))
    expect(await opening).toMatchObject({ opened: false, refusal: { message: expect.stringContaining('Choose the file again') } })
    expect(blocksOnScreen()).toEqual([])
    expect(saidOverThePage()).toEqual([])
  })

  it('is left to the store to refuse, with its message over the page, when something is typed while it loads', async () => {
    await blankVisit()
    const text = JSON.stringify(model([node('web', 'service')]))
    const file = fileOf(text)
    let reads = 0
    let typed = () => {}
    file.text = async () => {
      // The sheet reads the file first; the store reads it again, and is listening for typing by then.
      if (++reads === 2) typed()
      return text
    }

    const opening = openDiagramFile(file)
    typed = () => page.dispatchEvent(new Event('input'))

    expect(await opening).toEqual({ opened: false, refusal: null })
    expect(blocksOnScreen()).toEqual([])
    expect(saidOverThePage()).toEqual(['"orders.json" was not opened, because you made a change while it was loading. Open it again when you are done.'])
  })
})

describe('a flowchart or a deployed file confirmed in the sheet', () => {
  it('is drawn from Mermaid with the kinds confirmed, and the sheet closes once it is on screen', async () => {
    await blankVisit()

    expect(await submitImported('mermaid', FLOWCHART, '', ['', 'database'], 'Checkout')).toBe(true)

    expect(blocksOnScreen()).toEqual(['API gateway', 'Orders DB'])
    expect(useDiagrams.getState().name).toBe('Checkout')
    expect(useUi.getState().importing).toBe(false)
  })

  it('is drawn from a deployed file under the name given, or the file’s own, and the sheet closes', async () => {
    await blankVisit()

    expect(await submitImported('deployed', COMPOSE, 'web.yml', [], 'web')).toBe(true)

    expect(blocksOnScreen()).toEqual(['web'])
    expect(useUi.getState().importing).toBe(false)
  })

  it('throws the reason a flowchart cannot be read, and leaves the sheet open with nothing drawn', async () => {
    await blankVisit()

    await expect(submitImported('mermaid', 'Just a sentence about a system.', '', [], 'Checkout')).rejects.toThrow('The text holds no box yet.')

    expect(blocksOnScreen()).toEqual([])
    expect(useUi.getState().importing).toBe(true)
  })

  it('throws the reason a deployed file is not recognised, and leaves the sheet open', async () => {
    await blankVisit()

    await expect(submitImported('deployed', 'nothing here', 'notes.txt', [], 'Notes')).rejects.toThrow('Could not recognise this file as docker-compose YAML, Kubernetes manifests, or Terraform JSON.')

    expect(blocksOnScreen()).toEqual([])
    expect(useUi.getState().importing).toBe(true)
  })

  it('is not drawn, and the sheet stays open, when something is typed while it is read', async () => {
    await blankVisit()

    const drawing = submitImported('deployed', COMPOSE, 'web.yml', [], 'web')
    page.dispatchEvent(new Event('input'))

    expect(await drawing).toBe(false)
    expect(blocksOnScreen()).toEqual([])
    expect(useUi.getState().importing).toBe(true)
  })
})
