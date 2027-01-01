import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { createDiagramsState, diagramsKept, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useUndoStorage } from '../state/undoKeeper.ts'
import { model, node } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'

// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

// Where a sheet drawn again and again keeps its state between draws (testing/hookSlots.ts); nothing, when a test draws it once.
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => (active ? active.state(initial) : react.useState(initial)) }
})

import { Dialog } from './Dialog.tsx'
import { ImportSheet } from './ImportSheet.tsx'
import { IMPORT_HINTS, IMPORT_TABS } from './importSheet.ts'

/* The sheet that imports a system that exists already, as the person meets it: what it says, and what each control does. */

const FLOWCHART = ['flowchart LR', '  gate[API gateway]', '  db[Orders DB]', '  gate --> db'].join('\n')
const COMPOSE = 'services:\n  web:\n    image: nginx\n'

type Props = {
  id?: string
  name?: string
  'aria-label'?: string
  'aria-selected'?: boolean
  tabIndex?: number
  disabled?: boolean
  value?: string
  children?: unknown
  onClose: () => void
  onClick: () => void
  onChange: (event: { target: { value: string; files?: File[] } }) => void
  onKeyDown: (event: { key: string; preventDefault: () => void }) => void
}

/** What was drawn of `tag` (an element, or a component) last, and what its props were. */
const lastDraw = (tag: string | ((props: never) => unknown)) =>
  vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => (type === tag ? [props as Props] : []))

function sheet() {
  const hooks = hookSlots()
  // The sheet's tabs ask the page for the tab a key moved to, and what opened goes back to the drawing.
  vi.stubGlobal('document', Object.assign(new EventTarget(), { getElementById: vi.fn(() => null), querySelector: vi.fn(() => null) }))
  const draw = () => {
    hooks.reset()
    vi.mocked(jsxDEV).mockClear()
    active = hooks
    try {
      return renderToStaticMarkup(<ImportSheet />)
    } finally {
      active = undefined
    }
  }
  const find = (tag: string, by: Partial<Pick<Props, 'id' | 'name' | 'aria-label' | 'children'>>): Props => {
    const found = lastDraw(tag).find((props) => Object.entries(by).every(([key, value]) => props[key as keyof Props] === value))
    if (!found) throw new Error(`Missing <${tag} ${JSON.stringify(by)}>`)
    return found
  }
  /** Waits until `until` holds, then draws what came of it. */
  const settle = async (until: () => void) => {
    await vi.waitFor(until)
    return draw()
  }
  /** Presses the button whose only words are `words`, and draws what came of it. */
  const press = (words: string) => {
    find('button', { children: words }).onClick()
    return draw()
  }
  /** Hands a chosen file to the chooser named by its id. */
  const choose = (id: string, file: File) => void find('input', { id }).onChange({ target: { value: '', files: [file] } })
  /** Writes `text` in the box named Name. */
  const controlName = (text: string) => void find('input', { id: 'import-name' }).onChange({ target: { value: text } })
  draw()
  return { draw, find, settle, press, choose, controlName }
}

/** What the sheet says aloud: the words of its one status line, or undefined where it says nothing. */
const said = (html: string) =>
  html.match(/<div[^>]*role="status"[^>]*>(.*?)<\/div>/s)?.[1]
    ?.replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim() || undefined

const BESIDE_THIS_BLANK = 'It opens beside this blank system. Both are kept in this browser.'
const IN_PLACE_OF_BLANK = 'It takes the place of this blank system, which has nothing in it. Your other diagrams are not changed.'

const fileOf = (text: string, name = 'orders.json') => new File([text], name, { type: 'application/json' })
/** Writes `text` in the flowchart box, and draws what came of it. */
const paste = (view: ReturnType<typeof sheet>, text: string) => {
  view.find('textarea', { name: 'mermaid' }).onChange({ target: { value: text } })
  return view.draw()
}
const blocksOnScreen = () => useDiagram.getState().model.nodes.map(({ name }) => name)
const closed = () => expect(useUi.getState().importing).toBe(false)

beforeEach(async () => {
  const entries = new Map<string, string>()
  const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
  useDiagramStorage(storage)
  useUndoStorage(storage)
  useDiagram.setState(createInitialState(), true)
  // A first visit: one blank system nobody has named.
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.getState().adopt({ id: 'blank', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
  await useDiagram.getState().open(model([]))
  useUi.setState({ toasts: [], importing: true, saved: 'idle' })
})

afterEach(() => vi.unstubAllGlobals())

describe('the sheet for importing a system', () => {
  it('is not on show until it is asked for', () => {
    vi.mocked(jsxDEV).mockClear()
    useUi.setState({ importing: false })

    expect(renderToStaticMarkup(<ImportSheet />)).toBe('')
  })

  it('says where the system will be kept before anything is chosen, with the three ways above it', () => {
    const html = sheet().draw()

    expect(html).toContain('Import existing system')
    expect(html.indexOf(BESIDE_THIS_BLANK)).toBeLessThan(html.indexOf('Choose a file…'))
    expect(html).toContain(IMPORT_HINTS.file)
    for (const tab of IMPORT_TABS) expect(html, tab.source).toContain(`>${tab.label}</button>`)
  })

  it('is one stop for Tab in its row of tabs, and lands on where the system will be kept', () => {
    const html = sheet().draw()
    const tabs = [...html.matchAll(/role="tab" [^>]*/g)].map(([tab]) => [/tabindex="(-?\d)"/i.exec(tab)?.[1], tab.includes('aria-controls="import-tab-panel"')])

    expect(tabs).toEqual([['0', true], ['-1', true], ['-1', true]])
    expect(html).toMatch(/<p[^>]*tabindex="-1"[^>]*data-first[^>]*>[^<]*It opens/)
    expect(html).toContain('role="tabpanel" id="import-tab-panel" aria-labelledby="import-tab-file"')
  })

  it('moves round its tabs with the arrow keys, and says where a flowchart goes once its tab is chosen', () => {
    const view = sheet()
    expect(view.find('button', { children: 'Sruja file' }).tabIndex).toBe(0)

    view.find('button', { children: 'Sruja file' }).onKeyDown({ key: 'ArrowRight', preventDefault: vi.fn() })

    const html = view.draw()
    expect(html).toContain(IN_PLACE_OF_BLANK)
    expect(html).toContain(IMPORT_HINTS.mermaid)
    expect(html).toContain('aria-labelledby="import-tab-mermaid"')
    expect(view.find('button', { children: 'Mermaid' })['aria-selected']).toBe(true)
    expect(view.find('button', { children: 'Mermaid' }).tabIndex).toBe(0)
    // Nothing is in the box, so there is nothing to show or to draw yet.
    expect(view.find('textarea', { name: 'mermaid' }).value).toBe('')
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)
  })

  it('shows the kinds guessed from a pasted flowchart first, then draws what was confirmed and closes', async () => {
    const view = sheet()
    view.press('Mermaid')
    expect(paste(view, FLOWCHART)).not.toContain('form__notice is-warning')
    expect(view.find('button', { children: 'Show types' }).disabled).toBe(false)

    const shown = view.press('Show types')

    expect(shown).toContain('Kind of API gateway')
    expect(shown).toContain('Kind of Orders DB')
    view.find('select', { 'aria-label': 'Kind of API gateway' }).onChange({ target: { value: 'loadBalancer' } })
    view.draw()
    view.press('Draw it')

    expect(await view.settle(closed)).toBe('')
    expect(useDiagram.getState().model.nodes.map(({ type }) => type)).toEqual(['loadBalancer', 'database'])
  })

  it('says in the sheet why a flowchart cannot be read, keeps the words, and lets them be corrected', async () => {
    const view = sheet()
    view.press('Mermaid')
    paste(view, 'Just a sentence about a system.')
    view.press('Draw it')

    // The reason comes from the Mermaid reader, which says how to write a box.
    const refused = await view.settle(() => expect(said(view.draw())).toMatch(/^The text holds no box yet\./))
    expect(refused).toContain('form__notice is-warning')
    // The words are still in the box, and the sheet is still open with nothing drawn.
    expect(view.find('textarea', { name: 'mermaid' }).value).toBe('Just a sentence about a system.')
    expect(useUi.getState().importing).toBe(true)
    expect(blocksOnScreen()).toEqual([])

    expect(said(paste(view, FLOWCHART))).toBeUndefined()
  })

  it('draws a deployed file under its own name once it is chosen, and closes', async () => {
    const view = sheet()
    const empty = view.press('Deployed file')
    expect(empty).toContain('Choose deployed file…')
    expect(empty).toContain(IN_PLACE_OF_BLANK)
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)

    view.choose('import-deployed-file', fileOf(COMPOSE, 'web.yml'))

    const chosen = await view.settle(() => expect(view.draw()).toContain('Chosen: web.yml (change…)'))
    expect(chosen).toContain('value="web"')
    view.press('Draw it')

    expect(await view.settle(closed)).toBe('')
    expect(blocksOnScreen()).toEqual(['web'])
  })

  it('names the system after the deployed file chosen last, unless the person has written a name', async () => {
    const view = sheet()
    view.press('Deployed file')
    view.choose('import-deployed-file', fileOf('nothing here', 'readme.txt'))
    await view.settle(() => expect(view.draw()).toContain('value="readme"'))

    // The first file could not be read; the one chosen in its place names the system.
    view.choose('import-deployed-file', fileOf(COMPOSE, 'web.yml'))
    expect(await view.settle(() => expect(view.draw()).toContain('value="web"'))).toContain('value="web"')

    view.controlName('Checkout')
    expect(view.draw()).toContain('value="Checkout"')
    view.choose('import-deployed-file', fileOf(COMPOSE, 'billing.yml'))
    await view.settle(() => expect(view.draw()).toContain('Chosen: billing.yml (change…)'))
    expect(view.draw()).toContain('value="Checkout"')
  })

  it('explains why a blank deployment cannot be drawn', async () => {
    const view = sheet()
    view.press('Deployed file')
    view.choose('import-deployed-file', fileOf('  ', 'blank.yml'))
    await view.settle(() => expect(said(view.draw())).toContain('is empty'))
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)
  })

  it('ignores late deployment reads after replacing the file or switching tabs', async () => {
    const view = sheet()
    view.press('Deployed file')
    const slow = fileOf(COMPOSE, 'slow.yml')
    let finish!: (text: string) => void
    vi.spyOn(slow, 'text').mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const choose = (file: File) => view.choose('import-deployed-file', file)
    choose(slow)
    choose(fileOf(COMPOSE, 'newer.yml'))
    await view.settle(() => expect(view.draw()).toContain('Chosen: newer.yml'))
    finish(COMPOSE)
    await Promise.resolve()
    expect(view.draw()).toContain('value="newer"')

    choose(slow)
    view.draw()
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)
    view.press('Mermaid')
    view.press('Deployed file')
    finish(COMPOSE)
    await Promise.resolve()
    expect(view.draw()).not.toContain('slow.yml')
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)
  })

  it('keeps a name typed during a read and clears the selection when the next file is unreadable', async () => {
    const view = sheet()
    view.press('Deployed file')
    view.choose('import-deployed-file', fileOf(COMPOSE, 'web.yml'))
    view.controlName('Billing')
    await view.settle(() => expect(view.draw()).toContain('Chosen: web.yml'))
    expect(view.draw()).toContain('value="Billing"')

    const broken = fileOf('', 'broken.yml')
    vi.spyOn(broken, 'text').mockRejectedValue(new Error('unreadable'))
    view.choose('import-deployed-file', broken)
    await view.settle(() => expect(said(view.draw())).toContain('could not be read'))
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)
    expect(view.draw()).not.toContain('Chosen: web.yml')
    expect(view.draw()).toContain('value="Billing"')
  })

  it('refuses a deployed file over 5 MiB before calling text() and stays usable for a smaller file', async () => {
    const view = sheet()
    view.press('Deployed file')

    view.choose('import-deployed-file', fileOf(COMPOSE, 'alpha.yml'))
    await view.settle(() => expect(view.draw()).toContain('Chosen: alpha.yml'))
    const huge = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'huge-compose.yml')
    const read = vi.spyOn(huge, 'text')
    view.choose('import-deployed-file', huge)

    const refused = await view.settle(() => expect(said(view.draw())).toBe('"huge-compose.yml" is larger than 5 MiB. Open a smaller file.'))
    expect(refused).toContain('<li>Open a smaller file.</li>')
    expect(refused).not.toContain('Chosen: alpha.yml')
    expect(view.find('button', { children: 'Draw it' }).disabled).toBe(true)
    expect(read).not.toHaveBeenCalled()
    expect(useUi.getState().importing).toBe(true)
    expect(useUi.getState().toasts).toEqual([])

    view.choose('import-deployed-file', fileOf(COMPOSE, 'web.yml'))
    const chosen = await view.settle(() => expect(view.draw()).toContain('Chosen: web.yml (change…)'))
    expect(chosen).not.toContain('is larger than 5 MiB.')
  })

  it('says in the sheet why a deployed file is not recognised, and keeps the chosen file to be changed', async () => {
    const view = sheet()
    view.press('Deployed file')
    view.choose('import-deployed-file', fileOf('nothing here', 'notes.txt'))
    await view.settle(() => expect(view.draw()).toContain('Chosen: notes.txt (change…)'))
    view.press('Draw it')

    const refused = await view.settle(() => expect(said(view.draw())).toBe('Could not recognise this file as docker-compose YAML, Kubernetes manifests, or Terraform JSON.'))
    expect(refused).toContain('Chosen: notes.txt (change…)')
    expect(useUi.getState().importing).toBe(true)
    expect(blocksOnScreen()).toEqual([])
  })
})

describe('a diagram file chosen in the sheet', () => {
  it('opens beside what is kept, and the sheet closes', async () => {
    const view = sheet()
    const blankId = useDiagrams.getState().id

    view.choose('import-diagram-file', fileOf(JSON.stringify(model([node('web', 'service')]))))

    // A second press while it opens is ignored, and the button keeps the focus for the keyboard.
    view.draw()
    expect(view.find('button', { children: 'Opening…' }).disabled).not.toBe(true)
    view.find('button', { children: 'Opening…' }).onClick()

    expect(await view.settle(closed)).toBe('')
    expect(blocksOnScreen()).toEqual(['web'])
    const kept = diagramsKept()
    expect(kept.map((diagram) => diagram.id)).toContain(blankId)
    expect(kept.filter((diagram) => diagram.id !== blankId)).toHaveLength(1)
  })

  it('that is not a diagram is said in the sheet with its reasons: nothing kept changes, and another can be chosen', async () => {
    const view = sheet()
    const keptBefore = useDiagrams.getState().listing

    view.choose('import-diagram-file', fileOf('{ not json', 'notes.json'))

    const refused = await view.settle(() => expect(said(view.draw())).toBe('"notes.json" is not a Sruja diagram. Nothing was changed. This file is not valid JSON.'))
    expect(refused).toContain('<li>This file is not valid JSON.</li>')
    expect(view.find('button', { children: 'Choose another file…' }).disabled).not.toBe(true)
    expect(useUi.getState().importing).toBe(true)
    expect(useDiagrams.getState().listing).toEqual(keptBefore)
    expect(blocksOnScreen()).toEqual([])
    // The sheet says it itself: nothing is put on show behind it.
    expect(useUi.getState().toasts).toEqual([])
  })
})

describe('leaving the sheet', () => {
  it('changes nothing that is kept, after a file was refused', async () => {
    const view = sheet()
    const keptBefore = JSON.stringify(diagramsKept())
    const openBefore = useDiagrams.getState().id
    view.choose('import-diagram-file', fileOf('{ not json'))
    await view.settle(() => expect(said(view.draw())).toContain('is not a Sruja diagram'))

    // What the Close button and Escape both call.
    lastDraw(Dialog).at(-1)!.onClose()

    expect(await view.settle(closed)).toBe('')
    expect(JSON.stringify(diagramsKept())).toBe(keptBefore)
    expect(useDiagrams.getState().id).toBe(openBefore)
    expect(blocksOnScreen()).toEqual([])
  })

  it('changes nothing that is kept when nothing was chosen', async () => {
    const view = sheet()
    const keptBefore = JSON.stringify(diagramsKept())
    view.draw()

    lastDraw(Dialog).at(-1)!.onClose()

    expect(await view.settle(closed)).toBe('')
    expect(JSON.stringify(diagramsKept())).toBe(keptBefore)
  })
})
