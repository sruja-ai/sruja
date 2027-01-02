import { usePresentFocus } from './presentFocus.ts'
import { compareWith } from './comparisonMarks.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readClipboard, clipboardToPaste } from '../io/systemClipboard.ts'
import { copySelection, cutSelection, editsTheDiagram, useShortcuts } from './keyboard.ts'
import { pasteBlocks, showPasted } from './pasteBlocks.ts'
import { useUi } from '../state/ui.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { forgetSteps, stepBackAny, stepForwardAny } from '../state/structural.ts'
import { copiedInTab, forgetCut, markCut, takeReturningCut } from '../state/copied.ts'
import { emptyHistory } from '../state/history.ts'
import { emptyModel } from '../model/defaults.ts'
import { NOTE_TYPE } from '../model/notes.ts'
import { TYPING_GAP } from './toolKeys.ts'
import { DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { ReactFlowInstance } from '@xyflow/react'
import type { Saved, StorageLike, StoredDiagram, SystemRecord } from '../io/storage.ts'
import type { Flow, Layout, Model, ModelEdge, ModelNode } from '../model/types.ts'

// The hook needs a rendered page for two things only: the flow instance the canvas library gives
// it, and the effect that puts its listeners on the document. Both are stood in below, so the rest
// of the file can press the keys into the app's own stores and read what changed.
const flowMock = vi.hoisted(() => {
  type ViewCall = { method: string; args: unknown[] }
  const calls: ViewCall[] = []
  let zoom = 1
  return {
    calls,
    setZoom: (value: number) => {
      zoom = value
    },
    flow: {
      getZoom: () => zoom,
      zoomTo: (level: number) => {
        zoom = level
        calls.push({ method: 'zoomTo', args: [level] })
      },
      fitView: (options: unknown) => calls.push({ method: 'fitView', args: [options] }),
      screenToFlowPosition: (point: { x: number; y: number }) => ({ x: point.x, y: point.y }),
      flowToScreenPosition: (point: { x: number; y: number }) => ({ x: point.x, y: point.y }),
      getNodes: () => [] as { id: string }[],
      getNodesBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      setViewport: () => undefined,
      getNode: () => undefined,
    },
  }
})

// The cleanups the hook returns are kept, so a test can take the listeners off the page again.
const reactMock = vi.hoisted(() => ({ cleanups: [] as Array<() => void> }))

vi.mock('@xyflow/react', () => ({ useReactFlow: () => flowMock.flow }))

// The reading of the clipboard is stood in for, so a test can make it throw the way a paste nested
// past any bound once did: by default it answers as the real one does.
vi.mock('../io/systemClipboard.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../io/systemClipboard.ts')>()
  return { ...actual, clipboardToPaste: vi.fn(actual.clipboardToPaste) }
})

// The effect runs at once: there is no renderer here to schedule one, and what it does — the
// listeners it puts on the page — is exactly what the tests below press into.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useEffect: (effect: () => (() => void) | void) => {
      const cleanup = effect()
      if (cleanup) reactMock.cleanups.push(cleanup)
      return undefined
    },
  }
})

/*
 * What a key does on the canvas is decided in a handler that needs a page to be pressed in. Its source is read instead,
 * as the canvas's other chrome is, for what a person would otherwise only find out by pressing the key. The one part of it
 * that is plain, which keys would change the diagram, is asked directly: while the diagram is only looked at, those are not read.
 */

// Read at build time, so this test needs nothing from the file system.
const [keys] = Object.values(import.meta.glob<string>('./keyboard.ts', { eager: true, query: '?raw', import: 'default' }))

describe('what a key does on the canvas', () => {
  // Found by hand: the help sheet says "+" zooms in, and with Shift held the key was taken for the start of a name.
  it('reads a zoom key as one, with Shift held or without, before it looks for a tool key or the start of a name', () => {
    expect(keys).toMatch(/if \(event\.shiftKey && shiftCountsFor\(key\)\) \{/)
  })

  describe('while the diagram is only looked at', () => {
    const pressed = (key: string, shiftKey = false) => editsTheDiagram({ key, shiftKey })

    it('reads no key that would change the diagram: a letter, a tool, a rename, a nudge or the menu', () => {
      for (const key of ['a', 'L', '/', 'Enter', 'F2', 'F10', 'ContextMenu', 'ArrowLeft', 'ArrowUp']) expect(pressed(key), key).toBe(true)
      // A tool is chosen with Shift and a letter, and a capital is the start of a name.
      expect(pressed('l', true)).toBe(true)
      expect(pressed('b', true)).toBe(true)
    })

    it('reads the keys that move the view, open a sheet, leave the selection or go into another diagram', () => {
      for (const key of ['Escape', '?', '\\', '1', '!', '+', '=', '-', '_', '0', 'Shift', 'Tab']) expect(pressed(key), key).toBe(false)
      expect(pressed(' ')).toBe(false)
      // Shift and O opens the diagram a selected block stands for.
      expect(pressed('o', true)).toBe(false)
      expect(pressed('O', true)).toBe(false)
    })

    it('in the connect tool, Enter picks the chosen block and the arrows choose one, so two blocks are joined without a mouse', () => {
      // Enter goes through the same two presses a click makes (connectTool.ts), before it is read as a rename.
      expect(keys).toMatch(/if \(ui\.tool === 'connect' && \(key === 'Enter' \|\| key === 'F2'\)\) \{[\s\S]*?connectClick\(only\)/)
      expect(keys).toMatch(/if \(ui\.tool === 'connect'\) \{[\s\S]{0,220}?chooseJoinable\(direction\)/)
    })

    it('is asked of each key in the handler before any of them is read', () => {
      expect(keys).toMatch(/if \(editingLocked\(ui\) && editsTheDiagram\(event\)\) return/)
      // A chord may copy, and may not cut, double or group.
      expect(keys).toMatch(/key === 'x' && !locked/)
      expect(keys).toMatch(/key === 'd' && !locked/)
      expect(keys).toMatch(/key === 'g' && !locked/)
      // And nothing is pasted.
      expect(keys).toMatch(/if \(editingLocked\(useUi\.getState\(\)\)\) return\n(?:\s*\/\/[^\n]*\n)*\s+let clipboard/)
    })
  })

  it('gives Ctrl/Cmd+K to the map filter box first, and ignores the chord while presenting or while a sheet, a menu or the search stands open', () => {
    expect(keys).toMatch(
      /if \(key === 'k'\) \{[\s\S]*?if \(useUi\.getState\(\)\.presenting\) return[\s\S]*?if \(aSheetIsOpen\(\)\) return[\s\S]*?if \(focusMapFilter\(\)\) return[\s\S]*?setSearchOpen\(true\)/,
    )
  })

  it('reads no key of the canvas while the overview is on show: the page has the keys, and the drawing behind it keeps what it had', () => {
    // Found by measurement: Escape dropped the selection; a letter set the quick-add box, which opened the moment
    // the page was put away; undo, redo and a paste changed the drawing where nobody could see it; and the copy
    // chord put the canvas's picked blocks on the clipboard in place of the page's own selected words.
    // The search chord is read first, so Ctrl/Cmd+K still opens the search from the page. Of the other chords only
    // the one that saves is read there; every other is left to the browser, as a copy of the page's words should be.
    const search = keys!.indexOf("onCommandKey(event, 'k', flow)")
    const chord = keys!.indexOf("if (useUi.getState().overview && event.key.toLowerCase() !== 's') return")
    const modified = keys!.indexOf('onCommandKey(event, event.key.toLowerCase(), flow)')
    expect(search).toBeGreaterThan(-1)
    expect(chord).toBeGreaterThan(search)
    expect(modified).toBeGreaterThan(chord)
    // The gate stands before the table is asked, so no letter, tool key, zoom key, Enter, Space, arrow or Escape of
    // the canvas is read; and after the arrows with Alt, which walk the diagrams visited as they do anywhere.
    const walked = keys!.indexOf('useDiagrams.getState().historyStep(')
    const gate = keys!.indexOf('if (ui.overview) return')
    const table = keys!.indexOf('for (const handler of KEY_HANDLERS)')
    expect(walked).toBeGreaterThan(-1)
    expect(gate).toBeGreaterThan(walked)
    expect(table).toBeGreaterThan(gate)
    // A paste is read by the same rule: nothing is pasted into a canvas that is not on show.
    expect(keys).toMatch(/const onPaste = \(event: ClipboardEvent\) => \{[\s\S]*?if \(useUi\.getState\(\)\.overview\) return/)
  })

  it('the undo chord asks the newer history first: a structural step before the history of the diagram itself', () => {
    expect(keys).toMatch(
      /if \(key === 'z' \|\| key === 'y'\) \{[\s\S]*?finishEditing\(\)[\s\S]*?stepForwardAny\(\)[\s\S]*?stepBackAny\(\)/,
    )
  })

  it('nothing of the canvas is read while a deletion is being asked: the ask holds the keys', () => {
    // The ask stands in front like a sheet: Enter on it is its own, and the canvas behind reads nothing.
    expect(keys).toMatch(/if \(ui\.contextMenu \|\| ui\.exporting \|\| ui\.removing \|\| ui\.deleting \|\| ui\.detail\) return/)
  })

  it('Enter opens the diagram a block has inside it and names one that has none; F2 always names', () => {
    // The branch reads the tree of what is kept, not the old field: a block with an inside is one to go into.
    expect(keys).toMatch(
      /if \(key === 'Enter' \|\| key === 'F2'\) \{[\s\S]*?childOfBlock\([\s\S]*?setRenaming\(only\)[\s\S]*?zoomIn\(only\)/,
    )
    // The connect tool's Enter is a click, and is read before any of this.
    const connect = keys!.indexOf("ui.tool === 'connect' && (key === 'Enter' || key === 'F2')")
    const branch = keys!.indexOf("if (key === 'Enter' || key === 'F2') {", connect + 1)
    expect(connect).toBeGreaterThan(-1)
    expect(branch).toBeGreaterThan(connect)
  })

  it('the menu key with Shift is taken and left alone, as the shift branch did', () => {
    // The shift branch matched every key with Shift except the zoom keys, and handled only some of
    // them: the rest it took and did nothing with. Of those, the menu key is the only one with a
    // handler of its own further down, so a nothing of its own stands before that handler — without
    // it the menu opens with Shift held, which the branch kept shut.
    const swallowed = keys!.indexOf("matches: (event) => event.key === 'ContextMenu' && event.shiftKey")
    const menu = keys!.indexOf("matches: (event) => event.key === 'ContextMenu',")
    expect(swallowed).toBeGreaterThan(-1)
    expect(swallowed).toBeLessThan(menu)
  })

  it('leaves a surface that manages its own keys to itself, once the chord has had its say', () => {
    // The tree, a menu and the map's rail read their own keys: the canvas stands down on everything
    // pressed there — a letter, an arrow, Enter, Space, Escape — and holds none of it back, or a
    // letter typed on a tree row would open the quick-add box, and an arrow would move a block.
    // The chord is read first, so Ctrl/Cmd+K still reaches the map's filter box from a tree row;
    // the guard stands after it and before everything else the canvas would read — the modified
    // commands among them, so Ctrl/Cmd+D from the tree doubles no block.
    const chord = keys!.indexOf("onCommandKey(event, 'k', flow)")
    const guard = keys!.indexOf('if (inManagedSurface(event.target)) return')
    const modified = keys!.indexOf('onCommandKey(event, event.key.toLowerCase(), flow)')
    const enter = keys!.indexOf("if (key === 'Enter' || key === 'F2') {")
    const space = keys!.indexOf("if (key === ' ' && !event.repeat")
    const arrows = keys!.indexOf('const direction = ARROWS[key]')
    const escape = keys!.indexOf("if (key === 'Escape') {")
    expect(chord).toBeGreaterThan(-1)
    expect(guard).toBeGreaterThan(chord)
    expect(modified).toBeGreaterThan(guard)
    expect(enter).toBeGreaterThan(modified)
    expect(space).toBeGreaterThan(modified)
    expect(arrows).toBeGreaterThan(modified)
    expect(escape).toBeGreaterThan(modified)
  })

  it('reads no paste pressed on a surface that manages its own keys, by the one check the keys read', () => {
    // A paste whose target is inside the tree, a menu or the rail is that surface's to take or
    // leave: the canvas pastes no blocks from it, whatever the clipboard holds.
    expect(keys).toMatch(/const onPaste = \(event: ClipboardEvent\) => \{[\s\S]{0,200}?if \(inManagedSurface\(event\.target\)\) return/)
    // The keys and the paste consult the one check, not two copies of it.
    expect(keys).toMatch(
      /function inManagedSurface\(target: EventTarget \| null\): boolean \{\s*return target instanceof Element && target\.closest\('\[role="tree"\], \[role="menu"\], \.diagram-sidebar'\) !== null/,
    )
    // The listener stands after the keydown handler's own consultation.
    const guard = keys!.indexOf('if (inManagedSurface(event.target)) return')
    const paste = keys!.lastIndexOf('if (inManagedSurface(event.target)) return')
    expect(guard).toBeGreaterThan(-1)
    expect(paste).toBeGreaterThan(guard)
  })

  // Space with a block selected is the peek (spec 19, N.2b), a way and not an edit; the rest of the time the key
  // belongs to the pan, so nothing is held back unless a card was shown.
  it('peeks at what the selected block opens, through the held-key gate, and otherwise stays with the pan', () => {
    // The gate is the one the other ways go through: not while a name is typed, not on the control the key was pressed
    // on, and not while a sheet or the More sheet is in front.
    expect(keys!.indexOf("if (key === ' ' && !event.repeat && !isControl(event.target) && ui.morePage === null && !aSheetIsOpen()) {")).toBeGreaterThan(
      keys!.indexOf('isTyping(event.target)) return'),
    )
    expect(keys).toMatch(/if \(key === ' ' && !event\.repeat && !isControl\(event\.target\) && ui\.morePage === null && !aSheetIsOpen\(\)\) \{\s*if \(peekSelected\(\)\) event\.preventDefault\(\)/)
  })

  // The box is opened by a key, so the person closing it is usually on the keyboard too (issue #139):
  // the input is unmounted on close, and left alone the focus falls to the body — the next key is
  // read all the same (the canvas keys listen to the document), but nothing says where they went.
  // The drawing takes the focus back, the way beginning a new system gives it to the canvas. Read
  // from the source, as the wiring-only facts are: these tests have no page to close a box in.
  it('the quick-add box is put away into the drawing: the canvas has the focus when it closes, not the body', () => {
    const [quickAdd] = Object.values(import.meta.glob<string>('./QuickAdd.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(quickAdd).toMatch(/function closeRequest[\s\S]{0,460}?\.app__canvas'\)\?\.focus\(\)[\s\S]{0,160}setQuickAdd\(null\)/)
    // The add itself goes out through the same door: an exit that skips close() would leave the
    // keys on the body again.
    expect(quickAdd).toMatch(/const place[\s\S]*?if \(!at\) return close\(\)/)
  })
})

/*
 * A stand-in page: the handlers read the document, the window, the elements and the history, and the
 * test runner offers none of them. Each is given the least the keys ask of it, and what the page was
 * asked (`querySelector`, `getElementById`) is set per test.
 */
const documentListeners = new Map<string, (event: object) => void>()
const windowListeners = new Map<string, (event: object) => void>()
const documentFinds: Record<string, object> = {}
const elementsById: Record<string, object> = {}
const historyCalls: string[] = []
const focused: StubElement[] = []
const blurred: StubElement[] = []

/** The element of the stand-in page: what it is inside of, what it matches, and its data-id. */
class StubElement {
  readonly inside: readonly string[]
  readonly matching: readonly string[]
  readonly dataId: string | null

  constructor(inside: readonly string[] = [], matching: readonly string[] = [], dataId: string | null = null) {
    this.inside = inside
    this.matching = matching
    this.dataId = dataId
  }

  // Selectors are told apart by a fragment of them, which is all a stand-in needs.
  closest(selector: string): StubElement | null {
    return this.inside.some((fragment) => selector.includes(fragment)) ? this : null
  }

  matches(selector: string): boolean {
    return this.matching.some((fragment) => selector.includes(fragment))
  }

  getAttribute(name: string): string | null {
    return name === 'data-id' ? this.dataId : null
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  dispatchEvent(): boolean {
    return false
  }

  focus(): void {
    focused.push(this)
  }

  blur(): void {
    blurred.push(this)
  }
}

class StubHtmlElement extends StubElement {}

globalThis.Element = StubElement as unknown as typeof Element
globalThis.HTMLElement = StubHtmlElement as unknown as typeof HTMLElement
globalThis.CSS = { escape: (value: string) => value } as unknown as typeof CSS
globalThis.history = {
  back: () => historyCalls.push('back'),
  forward: () => historyCalls.push('forward'),
  pushState: () => historyCalls.push('pushState'),
  replaceState: () => historyCalls.push('replaceState'),
} as unknown as History
globalThis.location = { pathname: '/', search: '', hash: '' } as unknown as Location
globalThis.document = {
  addEventListener: (type: string, listener: (event: object) => void) => {
    documentListeners.set(type, listener)
  },
  removeEventListener: (type: string) => {
    documentListeners.delete(type)
  },
  querySelector: (selector: string) => documentFinds[selector] ?? null,
  getElementById: (id: string) => elementsById[id] ?? null,
  createElement: () => ({ click: () => undefined, remove: () => undefined }),
  body: { append: () => undefined },
  documentElement: {},
  fullscreenElement: null,
  activeElement: null,
} as unknown as Document
globalThis.window = {
  addEventListener: (type: string, listener: (event: object) => void) => {
    windowListeners.set(type, listener)
  },
  removeEventListener: (type: string) => {
    windowListeners.delete(type)
  },
} as unknown as Window & typeof globalThis

// The document of the stand-in page, writable where a test puts the focus somewhere.
const page = globalThis.document as unknown as { activeElement: Element | null }

/** A block of the diagram, with whatever else is known about it. */
function block(id: string, extra: Partial<ModelNode> = {}): ModelNode {
  return { id, type: 'service', name: `Block ${id}`, props: {}, ...extra }
}

/** A note beside the diagram: nothing joins to it. */
function note(id: string): ModelNode {
  return { id, type: NOTE_TYPE, name: `Note ${id}`, props: {} }
}

function connection(id: string, from: string, to: string): ModelEdge {
  return { id, from, to, props: {} }
}

/** A drawing with a place for every block in it. */
function drawing(nodes: readonly ModelNode[], edges: readonly ModelEdge[] = [], flows: readonly Flow[] = []): Model {
  const layout: Record<string, Layout> = {}
  for (const one of nodes) layout[one.id] = { x: 0, y: 0, w: 200, h: 64 }
  return { ...emptyModel(), nodes: [...nodes], edges: [...edges], layout, ...(flows.length > 0 ? { flows: [...flows] } : {}) }
}

/** The talk the diagram can give: two steps, so Home, End and the middle are all reachable. */
const TALK: Flow = {
  id: 'f1',
  name: 'Checkout',
  steps: [
    { id: 's1', type: 'intro', caption: 'The order comes in' },
    { id: 's2', type: 'message', caption: 'The payment is taken' },
  ],
}

/** The diagram the tests stand in: one block that opens a child, two more, a note and a connection. */
function theModel(): Model {
  return drawing([block('b1', { opens: 'd2' }), block('b2'), block('b3'), note('n1')], [connection('e1', 'b1', 'b2')], [TALK])
}

const SYSTEM: SystemRecord = { id: 'sys1', name: 'Shop', rootDiagramId: 'd1', createdAt: '2026-01-01', updatedAt: '2026-01-01' }

function kept(id: string, name: string, model: Model, parent: { diagramId: string; blockId: string } | null): StoredDiagram {
  return { id, name, model, viewport: DEFAULT_VIEWPORT, savedAt: 0, systemId: 'sys1', parent }
}

/** Puts the tree the keys walk into the storage the beforeEach gave: a root, and the child its first block opens. */
function seedTheTree(): void {
  const saved: Saved = {
    version: 3,
    open: 'd1',
    prefs: {},
    diagrams: [kept('d1', 'Root', theModel(), null), kept('d2', 'Child', drawing([block('c1')]), { diagramId: 'd1', blockId: 'b1' })],
    systems: { sys1: SYSTEM },
  }
  useDiagrams.getState().applySaved(saved)
}

// The stores start pristine here, before any test has touched them, so each test can be given that page again.
const pageStart = useUi.getState()
const diagramStart = useDiagram.getState()
const diagramsStart = useDiagrams.getState()

type Pressed = {
  shift?: boolean
  meta?: boolean
  ctrl?: boolean
  alt?: boolean
  code?: string
  repeat?: boolean
  composing?: boolean
  target?: EventTarget | null
  at?: number
}

/** Presses a key on the page and reports whether the canvas held it back, and from whom. */
function press(key: string, held: Pressed = {}): { prevented: boolean; stopped: boolean } {
  const marks = { prevented: false, stopped: false }
  const event = {
    key,
    shiftKey: held.shift ?? false,
    metaKey: held.meta ?? false,
    ctrlKey: held.ctrl ?? false,
    altKey: held.alt ?? false,
    code: held.code ?? '',
    repeat: held.repeat ?? false,
    target: held.target ?? null,
    timeStamp: held.at ?? 0,
    isComposing: held.composing ?? false,
    preventDefault: () => {
      marks.prevented = true
    },
    stopPropagation: () => {
      marks.stopped = true
    },
  } as KeyboardEvent
  const onKeyDown = documentListeners.get('keydown') as ((event: KeyboardEvent) => void) | undefined
  onKeyDown?.(event)
  return marks
}

/** Brings the browser's own paste event, with the plain text the system clipboard holds. */
function pasteFrom(text: string | null, target: EventTarget | null = null): { prevented: boolean } {
  const marks = { prevented: false }
  const event = {
    target,
    clipboardData: text === null ? null : { getData: (type: string) => (type === 'text/plain' ? text : '') },
    preventDefault: () => {
      marks.prevented = true
    },
  } as ClipboardEvent
  const onPaste = windowListeners.get('paste') as ((event: ClipboardEvent) => void) | undefined
  onPaste?.(event)
  return marks
}

/** The pointer last moved here, so the quick-add box opens there. */
function pointerAt(x: number, y: number): void {
  const onMove = documentListeners.get('pointermove') as ((event: { clientX: number; clientY: number }) => void) | undefined
  onMove?.({ clientX: x, clientY: y })
}

/** A press with the pointer, which commits a held tool key. */
function pointerPress(): void {
  const onPointer = documentListeners.get('pointerdown') as ((event: object) => void) | undefined
  onPointer?.({})
}

/** The page is left, so what was copied in the tab is forgotten and a held tool key commits. */
function leaveThePage(): void {
  const onLeave = windowListeners.get('blur') as (() => void) | undefined
  onLeave?.()
}

/** Lets the queued work of the stores answer: opening and saving a diagram land on later microtasks. */
const settle = async (): Promise<void> => {
  for (let step = 0; step < 6; step++) await Promise.resolve()
}

/** What the view was asked to do, one entry per call of that kind. */
function viewCalls(method: string): unknown[] {
  return flowMock.calls.filter((call) => call.method === method).map((call) => call.args[0])
}

/** The model on the canvas now. */
const drawn = (): Model => useDiagram.getState().model

describe('the keys, pressed into the app itself', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // The storage of the tab, fresh for each test, swapped in the way the app's own tests do.
    const held = new Map<string, string>()
    const storage: StorageLike = {
      getItem: (key) => held.get(key) ?? null,
      setItem: (key, value) => {
        held.set(key, value)
      },
      removeItem: (key) => {
        held.delete(key)
      },
    }
    useDiagramStorage(storage)
    useUi.setState({ ...pageStart, paletteOpen: true, selected: { nodes: [], edges: [] } }, true)
    useDiagram.setState({ ...diagramStart, model: theModel(), history: emptyHistory(), gesture: null, putOnScreen: true }, true)
    seedTheTree()
    useDiagrams.setState(
      { ...diagramsStart, id: 'd1', name: 'Root', viewport: null, listing: [], trail: [], missingOriginals: [], file: null, flush: () => undefined },
      true,
    )
    copiedInTab.forget()
    forgetCut()
    forgetSteps()
    for (const key of Object.keys(documentFinds)) delete documentFinds[key]
    for (const key of Object.keys(elementsById)) delete elementsById[key]
    historyCalls.length = 0
    focused.length = 0
    blurred.length = 0
    flowMock.calls.length = 0
    flowMock.setZoom(1)
    reactMock.cleanups.length = 0
    page.activeElement = null
    useShortcuts()
  })

  afterEach(() => {
    // Held keys and open nudges are settled, so nothing of one test leaks into the next.
    vi.runAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    // A throw staged for one paste must not wait for the next paste's read if that read never happens.
    vi.mocked(clipboardToPaste).mockReset()
  })

  describe('a tool key or a way key held to see whether a word is being typed', () => {
    it('a letter that follows a tool key at once is the rest of a word typed with a capital', () => {
      press('B', { shift: true, at: 1000 })
      press('i', { at: 1050 })
      // The tool stays as it was while the word is typed, and the search opens with both letters.
      expect(useUi.getState().tool).toBe('select')
      expect(useUi.getState().quickAdd?.query).toBe('Bi')
    })

    it('a letter that follows a way key at once is the rest of a word too, and the way never commits (issue #330)', () => {
      press('M', { shift: true, at: 1000 })
      press('a', { at: 1050 })
      // The seed is the way key's letter and the typed one, not the typed one twice, and the map stays where
      // it was: the hold ended with the word, so nothing fires when its timer would have.
      expect(useUi.getState().quickAdd?.query).toBe('Ma')
      expect(useUi.getState().paletteOpen).toBe(true)
      vi.advanceTimersByTime(TYPING_GAP + 1)
      expect(useUi.getState().paletteOpen).toBe(true)
    })

    it('a letter that follows Shift+U at once is the rest of a word too, and the level does not change', async () => {
      useDiagram.setState({ model: drawing([block('c1')]) })
      useDiagrams.setState({ id: 'd2', name: 'Child', trail: [{ diagram: 'd1', name: 'Root', block: 'b1' }] })
      press('U', { shift: true, at: 1000 })
      press('a', { at: 1050 })
      expect(useUi.getState().quickAdd?.query).toBe('Ua')
      await vi.advanceTimersByTimeAsync(TYPING_GAP + 1)
      await settle()
      expect(useDiagrams.getState().id).toBe('d2')
    })

    it('a letter that comes too late is a search on its own, and the tool key was one', () => {
      press('B', { shift: true, at: 1000 })
      press('i', { at: 1600 })
      expect(useUi.getState().tool).toBe('box')
      expect(useUi.getState().quickAdd?.query).toBe('i')
    })

    it('a letter typed into a field, or one still composing, is not the rest of a word', () => {
      press('B', { shift: true, at: 1000 })
      press('i', { at: 1050, target: new StubElement(['input']) })
      expect(useUi.getState().tool).toBe('box')
      expect(useUi.getState().quickAdd).toBeNull()
      press('U', { shift: true, at: 2000 })
      press('n', { at: 2050, composing: true })
      expect(useUi.getState().paletteOpen).toBe(true)
    })

    it('any other key commits the held tool key at once', () => {
      press('B', { shift: true, at: 1000 })
      // A key no handler of its own takes, so nothing after the commit undoes it.
      press('F1')
      expect(useUi.getState().tool).toBe('box')
    })

    it('a chord commits the held tool key at once', () => {
      press('B', { shift: true, at: 1000 })
      press('c', { ctrl: true, at: 1001 })
      expect(useUi.getState().tool).toBe('box')
    })

    it('a tool key held and left alone commits when the moment of a word has passed', () => {
      press('H', { shift: true, at: 1000 })
      expect(useUi.getState().tool).toBe('select')
      vi.advanceTimersByTime(TYPING_GAP + 1)
      expect(useUi.getState().tool).toBe('hand')
    })

    it('a press with the pointer commits the held tool key', () => {
      press('L', { shift: true, at: 1000 })
      pointerPress()
      expect(useUi.getState().tool).toBe('connect')
    })

    it('leaving the page commits the held tool key and forgets what was copied in the tab', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      expect(copiedInTab.current()).not.toBeNull()
      press('B', { shift: true, at: 1000 })
      leaveThePage()
      expect(useUi.getState().tool).toBe('box')
      expect(copiedInTab.current()).toBeNull()
    })

    // A held way key ends the same ways a held tool key does, at once, so its timer never fires after the key or
    // press that ended it (issue #330).
    it('any other key commits a held way key at once', () => {
      press('M', { shift: true, at: 1000 })
      press('F1')
      expect(useUi.getState().paletteOpen).toBe(false)
    })

    it('a press with the pointer commits a held way key', () => {
      press('M', { shift: true, at: 1000 })
      pointerPress()
      expect(useUi.getState().paletteOpen).toBe(false)
    })

    it('leaving the page commits a held way key', () => {
      press('M', { shift: true, at: 1000 })
      leaveThePage()
      expect(useUi.getState().paletteOpen).toBe(false)
    })

    it('a tool key pressed and repeating holds nothing', () => {
      press('B', { shift: true, repeat: true, at: 1000 })
      vi.advanceTimersByTime(TYPING_GAP * 2)
      expect(useUi.getState().tool).toBe('select')
    })

    it('a way key pressed and repeating holds nothing', () => {
      press('M', { shift: true, repeat: true, at: 1000 })
      vi.advanceTimersByTime(TYPING_GAP * 2)
      expect(useUi.getState().paletteOpen).toBe(true)
    })
  })

  describe('the chords held with Ctrl or Cmd', () => {
    it('Ctrl+K opens the search over the whole system', () => {
      const marks = press('k', { ctrl: true })
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().searchOpen).toBe(true)
    })

    it('Ctrl+K reaches the map filter box first, when the box is on the page and showing', () => {
      const boxCalls: string[] = []
      elementsById['map-filter'] = { offsetParent: {}, focus: () => boxCalls.push('focus') }
      press('k', { ctrl: true })
      expect(boxCalls).toEqual(['focus'])
      expect(useUi.getState().searchOpen).toBe(false)
    })

    it('a sheet that stands in front keeps the search chord', () => {
      documentFinds['.popover, [role="dialog"], [role="menu"]'] = {}
      press('k', { ctrl: true })
      expect(useUi.getState().searchOpen).toBe(false)
    })

    it('the search chord is read wherever the focus has gone, even into a field', () => {
      press('k', { ctrl: true, target: new StubElement(['input']) })
      expect(useUi.getState().searchOpen).toBe(true)
    })

    it('nothing of the canvas is read on a surface that manages its own keys, save the search chord', () => {
      const tree = new StubElement(['[role="tree"]'])
      press('a', { target: tree })
      expect(useUi.getState().quickAdd).toBeNull()
      press('k', { ctrl: true, target: tree })
      expect(useUi.getState().searchOpen).toBe(true)
    })

    it('while the overview is on show, only the search and the saving chord are read', async () => {
      useUi.setState({ overview: true })
      press('a')
      expect(useUi.getState().quickAdd).toBeNull()
      press('d', { ctrl: true })
      expect(drawn().nodes.length).toBe(4)
      press('k', { ctrl: true })
      expect(useUi.getState().searchOpen).toBe(true)
      const saved = press('s', { ctrl: true })
      expect(saved.prevented).toBe(true)
      await settle()
    })

    it('a chord pressed while a name is typed on the canvas changes nothing behind the name', () => {
      useUi.setState({ renaming: 'b2' })
      press('d', { ctrl: true })
      expect(drawn().nodes.length).toBe(4)
      expect(viewCalls('fitView').length).toBe(0)
    })

    it.each(['#quick-add-name', '#draft-system-name', '#quick-add-search', '#palette-search'])('keeps undo and redo inside %s', async field => {
      const target = new StubElement(['input', field])
      const before = drawn()
      useDiagram.getState().addBlock('service', { x: 320, y: 40 })
      expect(press('z', { ctrl: true, target }).prevented).toBe(false)
      expect(press('z', { meta: true, shift: true, target }).prevented).toBe(false)
      expect(press('y', { ctrl: true, target }).prevented).toBe(false)
      await settle()
      expect(drawn().nodes).toHaveLength(before.nodes.length + 1)
    })

    it('Ctrl+Z takes the last change back, after finishing the edit in the field', async () => {
      page.activeElement = new StubHtmlElement() as unknown as Element
      const before = drawing([block('b1')])
      const after = drawing([block('b1'), block('b2')])
      useDiagram.setState({ model: after, history: { past: [before], future: [] } })
      press('z', { ctrl: true })
      await settle()
      expect(blurred.length).toBeGreaterThan(0)
      expect(drawn().nodes.length).toBe(1)
    })

    it('Ctrl+Z takes a change back and Ctrl+Y and Ctrl+Shift+Z do it again', async () => {
      const before = drawing([block('b1')])
      const after = drawing([block('b1'), block('b2')])
      useDiagram.setState({ model: after, history: { past: [before], future: [] } })
      press('z', { ctrl: true })
      await settle()
      expect(drawn().nodes.length).toBe(1)
      press('y', { ctrl: true })
      await settle()
      expect(drawn().nodes.length).toBe(2)
      press('z', { ctrl: true })
      await settle()
      expect(drawn().nodes.length).toBe(1)
      press('Z', { ctrl: true, shift: true })
      await settle()
      expect(drawn().nodes.length).toBe(2)
    })

    it.each([true, false])('Ctrl+S still saves with a live dialog open: %s', async (modal) => {
      if (modal) documentFinds['.live-strip [role="dialog"][aria-modal="true"]'] = {}
      const marks = press('s', { ctrl: true })
      expect(marks.prevented).toBe(true)
      await settle()
    })

    it.each(['dialog.plan-canvas[open]', 'dialog.review-orbit[open]'])('leaves shortcuts and paste to %s', async (selector) => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      const original = drawn()
      documentFinds[selector] = {}
      expect(press('a', { ctrl: true }).prevented).toBe(false)
      expect(press('d', { ctrl: true }).prevented).toBe(false)
      expect(press('z', { ctrl: true }).prevented).toBe(false)
      expect(press('s', { ctrl: true }).prevented).toBe(false)
      expect(press('ArrowRight').prevented).toBe(false)
      expect(pasteFrom(copiedInTab.current()?.text ?? '').prevented).toBe(false)
      await settle()
      expect(drawn()).toEqual(original)
    })

    it('Ctrl+Enter starts the talk of the flow the diagram has', () => {
      press('Enter', { ctrl: true })
      expect(useUi.getState().presenting?.flowId).toBe('f1')
    })

    it('Ctrl+C copies the chosen blocks, and a plain copy is not a cut', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      markCut('d1')
      press('c', { ctrl: true })
      const text = copiedInTab.current()?.text ?? ''
      expect(text).toContain('Block b2')
      expect(takeReturningCut('d1', readClipboard(text)!)).toBe(false)
    })

    it('Ctrl+X cuts: the blocks go, and the paste remembers the diagram they came from', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('x', { ctrl: true })
      expect(drawn().nodes.some((one) => one.id === 'b2')).toBe(false)
      expect(takeReturningCut('d1', readClipboard(copiedInTab.current()?.text ?? '')!)).toBe(true)
    })

    it('a block with a diagram inside is not cut: it is copied instead, and said so', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      press('x', { ctrl: true })
      expect(drawn().nodes.some((one) => one.id === 'b1')).toBe(true)
      expect(useUi.getState().toasts[0]?.message).toContain('cannot be cut')
    })

    it('Ctrl+D doubles the chosen blocks and selects the copies', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('d', { ctrl: true })
      expect(drawn().nodes.length).toBe(5)
      expect(useUi.getState().selected.nodes[0]).not.toBe('b2')
      // The copy lands where the eye already is, so the view is not moved.
      expect(viewCalls('fitView').length).toBe(0)
    })

    it('Ctrl+G draws a group round the choice, and Ctrl+Shift+G takes it away', () => {
      useUi.setState({ selected: { nodes: ['b1', 'b2'], edges: [] } })
      press('g', { ctrl: true })
      expect(drawn().nodes.some((one) => one.type === 'group')).toBe(true)
      press('G', { ctrl: true, shift: true })
      expect(drawn().nodes.some((one) => one.type === 'group')).toBe(false)
    })

    it('Ctrl+A chooses everything in the diagram', () => {
      press('a', { ctrl: true })
      expect(useUi.getState().selected.nodes).toEqual(['b1', 'b2', 'b3', 'n1'])
      expect(useUi.getState().selected.edges).toEqual(['e1'])
    })

    it('in view-friendly mode a chord may copy and choose, and may not cut, double or group', () => {
      useUi.setState({ viewOnly: true })
      press('x', { ctrl: true })
      press('d', { ctrl: true })
      press('g', { ctrl: true })
      expect(drawn().nodes.length).toBe(4)
      expect(drawn().nodes.some((one) => one.type === 'group')).toBe(false)
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('c', { ctrl: true })
      expect(copiedInTab.current()?.text).toContain('Block b2')
      press('a', { ctrl: true })
      expect(useUi.getState().selected.nodes.length).toBe(4)
    })
  })

  describe('the gates before the table of keys', () => {
    it('a letter pressed while a name is typed on the canvas is the name to finish', () => {
      useUi.setState({ renaming: 'b2' })
      press('a')
      expect(useUi.getState().quickAdd).toBeNull()
    })

    it('Alt and the left or right arrow walks the diagrams visited, as the browser buttons do', () => {
      press('ArrowRight', { alt: true })
      expect(historyCalls).toEqual(['forward'])
      press('ArrowLeft', { alt: true })
      expect(historyCalls).toEqual(['forward', 'back'])
    })

    it('Alt and the up arrow goes to the diagram above, picking the block it hangs from', async () => {
      useDiagram.setState({ model: drawing([block('c1')]) })
      useDiagrams.setState({ id: 'd2', name: 'Child', trail: [{ diagram: 'd1', name: 'Root', block: 'b1' }] })
      const marks = press('ArrowUp', { alt: true })
      expect(marks.prevented).toBe(true)
      await settle()
      expect(useDiagrams.getState().id).toBe('d1')
      expect(useUi.getState().selected.nodes).toEqual(['b1'])
    })

    it('a menu that is open keeps Alt and the up arrow', () => {
      useUi.setState({ contextMenu: { x: 0, y: 0, target: 'pane' } })
      press('ArrowUp', { alt: true })
      expect(useDiagrams.getState().id).toBe('d1')
    })

    it('a key pressed with Alt alone, or one still composing, is left to the browser', () => {
      press('j', { alt: true })
      press('j', { composing: true })
      expect(useUi.getState().quickAdd).toBeNull()
    })

    it('while the overview is on show the page has the keys: a letter opens no box and Escape is its own', () => {
      useUi.setState({ overview: true, selected: { nodes: ['b2'], edges: [] } })
      press('a')
      expect(useUi.getState().quickAdd).toBeNull()
      press('Escape')
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
    })

    it('a menu or a dialog that stands in front has the keys', () => {
      useUi.setState({ contextMenu: { x: 0, y: 0, target: 'pane' } })
      press('a')
      expect(useUi.getState().quickAdd).toBeNull()
    })

    it('while the diagram is only looked at, no key that would change it is read; the ways still are', () => {
      // A key with Shift that no handler takes as pressed is not a change either, whatever the table makes of it.
      expect(editsTheDiagram({ key: 'F1', shiftKey: true })).toBe(false)
      useUi.setState({ viewOnly: true })
      press('a')
      expect(useUi.getState().quickAdd).toBeNull()
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowRight')
      expect(drawn().layout.b2?.x).toBe(0)
      press('Escape')
      expect(useUi.getState().selected.nodes).toEqual([])
    })

    it('Enter pressed on a block that is not chosen is that block to take, not the canvas', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('Enter', { target: new StubElement([], ['react-flow__node'], 'b3') })
      expect(useUi.getState().renaming).toBeNull()
    })

    it('Enter pressed on the chosen block is read as the rename it is', () => {
      useUi.setState({ selected: { nodes: ['b3'], edges: [] } })
      press('Enter', { target: new StubElement([], ['react-flow__node'], 'b3') })
      expect(useUi.getState().renaming).toBe('b3')
    })

    it('F2 pressed on a block that is not chosen picks it first, then names it', () => {
      press('F2', { target: new StubElement([], ['react-flow__node'], 'b3') })
      expect(useUi.getState().selected.nodes).toEqual(['b3'])
      expect(useUi.getState().renaming).toBe('b3')
    })

    it('an arrow pressed on a button inside a block moves nothing: the button is the one to answer it', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowUp', { target: new StubElement(['react-flow__node']) })
      expect(drawn().layout.b2?.y).toBe(0)
    })
  })

  describe('Enter and F2', () => {
    it('Enter opens the diagram a block has inside it', async () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      press('Enter')
      await settle()
      expect(useDiagrams.getState().id).toBe('d2')
    })

    it('Enter names a block that has no inside', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('Enter')
      expect(useUi.getState().renaming).toBe('b2')
    })

    it('F2 always names, even a block that has an inside', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      press('F2')
      expect(useUi.getState().renaming).toBe('b1')
    })

    it('with nothing chosen, or two things, or a connection, or held down, or on a control, Enter names nothing', () => {
      press('Enter')
      press('F2')
      useUi.setState({ selected: { nodes: ['b1', 'b2'], edges: [] } })
      press('Enter')
      useUi.setState({ selected: { nodes: [], edges: ['e1'] } })
      press('Enter')
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('Enter', { repeat: true })
      press('Enter', { target: new StubElement(['button']) })
      expect(useUi.getState().renaming).toBeNull()
    })
  })

  describe('the connect tool', () => {
    it('Enter makes the press a click would: the first names where the link starts, the second joins the two', () => {
      useUi.setState({ tool: 'connect', selected: { nodes: ['b2'], edges: [] } })
      press('Enter')
      expect(useUi.getState().linkFrom).toBe('b2')
      useUi.setState({ selected: { nodes: ['b3'], edges: [] } })
      press('Enter')
      expect(useUi.getState().linkFrom).toBeNull()
      expect(drawn().edges.length).toBe(2)
    })

    it('Shift+L with a block selected starts the link there, so an arrow and Enter join it, and one undo takes that back', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('L', { shift: true, at: 1000 })
      vi.advanceTimersByTime(TYPING_GAP + 1)
      expect(useUi.getState().linkFrom).toBe('b2')
      press('ArrowRight')
      press('Enter')
      expect(drawn().edges.at(-1)).toMatchObject({ from: 'b2', to: 'b3' })
      useDiagram.getState().undo()
      expect(drawn().edges.length).toBe(1)
    })

    it('Enter at once after Shift+L keeps the selected block as the start', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('L', { shift: true, at: 1000 })
      press('Enter', { at: 1100 })
      expect(useUi.getState()).toMatchObject({ tool: 'connect', linkFrom: 'b2' })
    })

    it('a name typed with a capital L starts no link from the selected block', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('L', { shift: true, at: 1000 })
      press('o', { at: 1100 })
      expect(useUi.getState()).toMatchObject({ tool: 'select', linkFrom: null })
    })

    it('F2 in the connect tool is the same press a click makes', () => {
      useUi.setState({ tool: 'connect', selected: { nodes: ['b2'], edges: [] } })
      press('F2')
      expect(useUi.getState().linkFrom).toBe('b2')
      useUi.setState({ selected: { nodes: ['b3'], edges: [] } })
      press('F2')
      expect(drawn().edges.length).toBe(2)
    })

    it('Enter with nothing chosen starts no link', () => {
      useUi.setState({ tool: 'connect' })
      press('Enter')
      expect(useUi.getState().linkFrom).toBeNull()
    })

    it('Enter on a note gives the link up and says why', () => {
      useUi.setState({ tool: 'connect', selected: { nodes: ['n1'], edges: [] } })
      press('Enter')
      expect(useUi.getState().linkFrom).toBeNull()
      expect(useUi.getState().toasts[0]?.message).toContain('note')
    })

    it('a repeating Enter starts no second link', () => {
      useUi.setState({ tool: 'connect', selected: { nodes: ['b2'], edges: [] } })
      press('Enter')
      press('Enter', { repeat: true })
      expect(useUi.getState().linkFrom).toBe('b2')
      expect(drawn().edges.length).toBe(1)
    })

    it('the arrows carry the choice to the next block that can be joined and back', () => {
      useUi.setState({ tool: 'connect' })
      const marks = press('ArrowRight')
      expect(marks.prevented).toBe(true)
      expect(marks.stopped).toBe(true)
      expect(useUi.getState().selected.nodes).toEqual(['b1'])
      press('ArrowDown')
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
      press('ArrowLeft')
      expect(useUi.getState().selected.nodes).toEqual(['b1'])
      press('ArrowUp')
      expect(useUi.getState().selected.nodes).toEqual(['b3'])
      press('ArrowRight')
      expect(useUi.getState().selected.nodes).toEqual(['b1'])
    })

    it('from nothing chosen, going back lands on the last block that can be joined', () => {
      useUi.setState({ tool: 'connect' })
      press('ArrowLeft')
      expect(useUi.getState().selected.nodes).toEqual(['b3'])
    })

    it('in a diagram with nothing that joins, the arrows choose nothing', () => {
      useDiagram.setState({ model: drawing([note('n1')]) })
      useUi.setState({ tool: 'connect' })
      const marks = press('ArrowRight')
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().selected.nodes).toEqual([])
    })
  })

  describe('the arrows outside the connect tool', () => {
    it.each(['dialog.assistant', 'dialog.drawing-chat'])('leaves shortcuts inside %s while the canvas stays editable', async (dialog) => {
      const target = new StubElement([dialog])
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      expect(press('Escape', { target }).prevented).toBe(false)
      expect(useUi.getState().selected.nodes).toEqual(['b1'])
      press('ArrowRight')
      expect(press('z', { ctrl: true, target }).prevented).toBe(false)
      expect(press('z', { meta: true, shift: true, target }).prevented).toBe(false)
      expect(press('ArrowRight', { target }).prevented).toBe(false)
      await settle()
      expect(drawn().layout.b1?.x).toBe(1)
      press('ArrowRight')
      expect(drawn().layout.b1?.x).toBe(2)
    })

    it('keeps editing shortcuts out of live dialogs while other sheets retain their canvas shortcuts', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      documentFinds['[role="dialog"][aria-modal="true"]'] = {}
      expect(press('ArrowRight').prevented).toBe(true)
      documentFinds['.live-strip [role="dialog"][aria-modal="true"]'] = {}
      expect(press('ArrowRight').prevented).toBe(false)
      expect(drawn().layout.b1?.x).toBe(1)
    })

    it('an arrow nudges the chosen blocks one unit, and with Shift ten', () => {
      useUi.setState({ selected: { nodes: ['b1', 'b2'], edges: [] } })
      const marks = press('ArrowRight')
      expect(marks.prevented).toBe(true)
      expect(marks.stopped).toBe(true)
      expect(drawn().layout.b1?.x).toBe(1)
      expect(drawn().layout.b2?.x).toBe(1)
      press('ArrowUp', { shift: true })
      expect(drawn().layout.b1?.y).toBe(-10)
    })

    it('a chosen block with no place of its own is nudged from the corner', () => {
      useDiagram.setState({ model: { ...drawing([block('b2')]), layout: {} } })
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowRight')
      expect(drawn().layout.b2).toEqual({ x: 1, y: 0, w: 200, h: 64 })
    })

    it('the moves of one held-down key are one step, closed a moment after the last repeat', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowRight')
      press('ArrowRight')
      expect(useDiagram.getState().history.past.length).toBe(0)
      vi.advanceTimersByTime(701)
      expect(useDiagram.getState().history.past.length).toBe(1)
      expect(drawn().layout.b2?.x).toBe(2)
    })

    it('Ctrl+Z immediately undoes just the nudge and leaves it redoable after the timer', async () => {
      const id = useDiagram.getState().addBlock('service', { x: 440, y: 0 }, undefined, 'Checkout')
      useUi.setState({ selected: { nodes: [id], edges: [] } })
      press('ArrowRight', { shift: true })
      expect(drawn().layout[id]?.x).toBe(450)
      press('z', { ctrl: true })
      await settle()
      expect(drawn().layout[id]?.x).toBe(440)
      vi.advanceTimersByTime(701)
      press('y', { ctrl: true })
      await settle()
      expect(drawn().layout[id]?.x).toBe(450)
    })

    it('toolbar Undo settles a repeated nudge without its timer ending the next drag', async () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowRight')
      press('ArrowRight')
      await stepBackAny()
      expect(drawn().layout.b2?.x).toBe(0)
      const diagram = useDiagram.getState()
      diagram.beginGesture()
      diagram.gestureMove([{ id: 'b2', x: 50, y: 0 }])
      vi.advanceTimersByTime(701)
      expect(useDiagram.getState().gesture).not.toBeNull()
      diagram.gestureMove([{ id: 'b2', x: 60, y: 0 }])
      diagram.endGesture()
      await stepBackAny()
      expect(drawn().layout.b2?.x).toBe(0)
    })

    it('a fresh nudge replaces the redo branch before toolbar Redo reads it', async () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowRight')
      vi.advanceTimersByTime(701)
      await stepBackAny()
      press('ArrowLeft')
      await stepForwardAny()
      expect(drawn().layout.b2?.x).toBe(-1)
      expect(useDiagram.getState().history.future).toEqual([])
    })

    it('locked blocks stay where they are', () => {
      useDiagram.setState({ model: drawing([block('b2', { locked: true })]) })
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      const marks = press('ArrowRight')
      expect(marks.prevented).toBe(true)
      expect(drawn().layout.b2?.x).toBe(0)
    })

    it('an arrow with nothing chosen moves nothing and holds nothing back', () => {
      const marks = press('ArrowRight')
      expect(marks.prevented).toBe(false)
      expect(drawn().nodes.length).toBe(4)
    })

    it('an arrow pressed on a tab moves the tab, not a block', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('ArrowRight', { target: new StubElement(['[role="tab"]']) })
      expect(drawn().layout.b2?.x).toBe(0)
    })
  })

  describe('Space', () => {
    it('with one block chosen, Space peeks at what its marker opens', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      const marks = press(' ')
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().peekBlock).toBe('b1')
    })

    it('with nothing to peek at, Space goes on to the pan', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      const marks = press(' ')
      expect(marks.prevented).toBe(false)
      expect(useUi.getState().peekBlock).toBeNull()
    })

    it('on a control, while the More sheet is open, or while a sheet stands in front, Space is not the peek', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      press(' ', { target: new StubElement(['button']) })
      expect(useUi.getState().peekBlock).toBeNull()
      useUi.setState({ morePage: 'shortcuts' })
      press(' ')
      expect(useUi.getState().peekBlock).toBeNull()
      useUi.setState({ morePage: null })
      documentFinds['.popover, [role="dialog"], [role="menu"]'] = {}
      press(' ')
      expect(useUi.getState().peekBlock).toBeNull()
    })

    it('a repeating Space is the pan, not a peek a second time', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      const marks = press(' ', { repeat: true })
      expect(marks.prevented).toBe(false)
    })
  })

  describe('Escape', () => {
    it('leaves the selection, the link, the layer, the tool, the previewed step and the recording', () => {
      useUi.setState({
        selected: { nodes: ['b2'], edges: [] },
        tool: 'connect',
        linkFrom: 'b2',
        layerFocus: 'l1',
        comparisonShown: { otherId: 'o', otherName: 'Other', marksFor: compareWith({ model: useDiagram.getState().model, packs: [] }) },
        stepId: 's1',
        recording: true,
      })
      const marks = press('Escape')
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().selected.nodes).toEqual([])
      expect(useUi.getState().tool).toBe('select')
      expect(useUi.getState().linkFrom).toBeNull()
      expect(useUi.getState().layerFocus).toBeNull()
      expect(useUi.getState().comparisonShown).toBeNull()
      expect(useUi.getState().stepId).toBeNull()
      expect(useUi.getState().recording).toBe(false)
    })

    it('an inline editor cancels its draft before the canvas clears the selection', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('Escape', { target: new StubElement(['[data-handles-escape]']) })
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
    })

    it('the More sheet, or a sheet that stands in front, closes first: the selection stands', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] }, morePage: 'shortcuts' })
      press('Escape')
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
      useUi.setState({ morePage: null })
      documentFinds['.popover, [role="dialog"]'] = {}
      press('Escape')
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
    })
  })

  describe('the sheets and the view', () => {
    it('? opens the shortcuts sheet, and ? again puts it away', () => {
      press('?')
      expect(useUi.getState().morePage).toBe('shortcuts')
      press('?')
      expect(useUi.getState().morePage).toBeNull()
    })

    it('\\ hides both side panels, and \\ again brings back the ones that were open', () => {
      press('\\')
      expect(useUi.getState().paletteOpen).toBe(false)
      expect(useUi.getState().panelOpen).toBe(false)
      press('\\')
      expect(useUi.getState().paletteOpen).toBe(true)
      expect(useUi.getState().panelOpen).toBe(true)
    })

    it('Shift and 1 fits what is chosen, the blocks of the chosen connections included', () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: ['e1', 'gone'] } })
      press('1', { shift: true })
      const [asked] = viewCalls('fitView') as [{ nodes: { id: string }[] }]
      // A chosen connection that is not in the diagram adds nothing.
      expect(asked?.nodes.map((node) => node.id).sort()).toEqual(['b1', 'b2'])
    })

    it('the 1 key with Shift, whatever the layout makes of it, fits the selection; with nothing chosen, nothing moves', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('!', { shift: true, code: 'Digit1' })
      expect(viewCalls('fitView').length).toBe(1)
      useUi.setState({ selected: { nodes: [], edges: [] } })
      press('1', { shift: true })
      expect(viewCalls('fitView').length).toBe(1)
    })

    it('+ and = zoom in, - and _ zoom out, 0 resets and 1 fits the whole diagram', () => {
      press('+')
      expect(viewCalls('zoomTo')).toEqual([1.25])
      expect(useUi.getState().viewFollows).toBe(false)
      press('=')
      expect(viewCalls('zoomTo')).toEqual([1.25, 1.5625])
      press('-')
      expect(viewCalls('zoomTo')[2]).toBeCloseTo(1.25)
      press('_')
      expect(viewCalls('zoomTo')[3]).toBeCloseTo(1)
      press('0')
      expect(viewCalls('zoomTo')[4]).toBe(1)
      press('1')
      expect(viewCalls('fitView').length).toBe(1)
      expect(useUi.getState().viewFollows).toBe(true)
    })

    it('the zoom stops at the limits', () => {
      flowMock.setZoom(2.4)
      press('+')
      expect(viewCalls('zoomTo')).toEqual([2.5])
      flowMock.setZoom(0.21)
      press('-')
      expect(viewCalls('zoomTo')).toEqual([2.5, 0.2])
    })

    it('zooms in from a wide fit but never enlarges it on minus', () => {
      flowMock.setZoom(0.16)
      press('+')
      expect(viewCalls('zoomTo')).toEqual([0.2])
      flowMock.setZoom(0.16)
      press('-')
      expect(viewCalls('zoomTo')).toEqual([0.2])
    })

    it('1 fits the whole diagram with the floor of such a fit, so a wide one is shown whole below the limits', () => {
      press('1')
      expect(viewCalls('fitView')).toEqual([{ padding: 80, duration: 400, maxZoom: 1, minZoom: 0 }])
    })
  })

  describe('the menu keys', () => {
    it('the menu key opens the menu of what is chosen, at its top-left corner', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      const marks = press('ContextMenu')
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().contextMenu).toEqual({ x: 0, y: 0, target: 'node' })
    })

    it('the menu key with Shift is taken and left alone: no menu opens', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      const marks = press('ContextMenu', { shift: true })
      expect(marks.prevented).toBe(false)
      expect(useUi.getState().contextMenu).toBeNull()
    })

    it('Shift+F10 opens the menu as the menu key does', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('F10', { shift: true })
      expect(useUi.getState().contextMenu?.target).toBe('node')
    })
  })

  describe('the tool keys and the way keys', () => {
    it('a tool is chosen with Shift and a letter, held for the moment of a word', () => {
      const choices: readonly [string, string][] = [
        ['V', 'select'],
        ['H', 'hand'],
        ['L', 'connect'],
        ['B', 'box'],
      ]
      for (const [letter, tool] of choices) {
        press(letter, { shift: true, at: 1000 })
        vi.advanceTimersByTime(TYPING_GAP + 1)
        expect(useUi.getState().tool, letter).toBe(tool)
      }
    })

    it('Shift+M hides the map, and Shift+M again brings it back', () => {
      press('M', { shift: true, at: 1000 })
      vi.advanceTimersByTime(TYPING_GAP + 1)
      expect(useUi.getState().paletteOpen).toBe(false)
      press('M', { shift: true, at: 2000 })
      vi.advanceTimersByTime(TYPING_GAP + 1)
      expect(useUi.getState().paletteOpen).toBe(true)
    })

    it('Shift+U goes up a level once the moment of a word has passed', async () => {
      useDiagram.setState({ model: drawing([block('c1')]) })
      useDiagrams.setState({ id: 'd2', name: 'Child', trail: [{ diagram: 'd1', name: 'Root', block: 'b1' }] })
      press('U', { shift: true, at: 1000 })
      await vi.advanceTimersByTimeAsync(TYPING_GAP + 1)
      await settle()
      expect(useDiagrams.getState().id).toBe('d1')
    })
  })

  describe('the quick-add box', () => {
    it('a letter starts it seeded with the letter, and a slash starts it empty', () => {
      press('a')
      expect(useUi.getState().quickAdd?.query).toBe('a')
      press('/')
      expect(useUi.getState().quickAdd?.query).toBe('')
      press('/', { shift: true })
      expect(useUi.getState().quickAdd?.query).toBe('')
    })

    it('a capital starts it seeded with the capital', () => {
      press('X', { shift: true })
      expect(useUi.getState().quickAdd?.query).toBe('X')
    })

    it('the box opens where the pointer last was, or in the middle of the canvas when it is elsewhere', () => {
      // The pointer has not moved yet in this run, so the middle of the canvas is the spot.
      documentFinds['.react-flow'] = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }) }
      press('a')
      expect(useUi.getState().quickAdd?.x).toBe(200)
      expect(useUi.getState().quickAdd?.y).toBe(150)
      pointerAt(120, 80)
      press('a')
      expect(useUi.getState().quickAdd?.x).toBe(120)
      expect(useUi.getState().quickAdd?.y).toBe(80)
      expect(useUi.getState().quickAdd?.placeAt).toEqual({ x: 120, y: 80 })
    })

    it.each([note('source'), block('source', { type: 'group' }), block('source', { type: 'group', opens: 'd2' })])('only joins a selected group with an inside diagram, never a note ($type, $opens)', source => {
      useDiagram.setState({ model: drawing([source]) })
      useUi.setState({ selected: { nodes: [source.id], edges: [] } })
      press('a')
      expect(useUi.getState().quickAdd?.connectFrom).toBe(source.opens ? source.id : undefined)
      expect(Boolean(useUi.getState().quickAdd?.placeAt)).toBe(!source.opens)
    })

    it('with one block chosen the new one is joined to it, and lands beside it rather than at the pointer', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('a')
      expect(useUi.getState().quickAdd?.connectFrom).toBe('b2')
      expect(useUi.getState().quickAdd?.placeAt).toBeUndefined()
    })

    it('Shift+O opens the diagram a chosen block stands for', async () => {
      useUi.setState({ selected: { nodes: ['b1'], edges: [] } })
      const marks = press('O', { shift: true })
      expect(marks.prevented).toBe(true)
      await settle()
      expect(useDiagrams.getState().id).toBe('d2')
    })

    it('Shift+O with nowhere to go starts a name with the capital', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('O', { shift: true })
      expect(useUi.getState().quickAdd?.query).toBe('O')
    })

    it('a key none of the handlers takes is left to the browser', () => {
      const marks = press('F1')
      expect(marks.prevented).toBe(false)
      expect(useUi.getState().quickAdd).toBeNull()
    })
  })

  describe('the paste', () => {
    it('what was copied in the tab is pasted back with new ids, and selected', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      const text = copiedInTab.current()?.text
      expect(text).toBeDefined()
      const marks = pasteFrom(text ?? '')
      expect(marks.prevented).toBe(true)
      expect(drawn().nodes.length).toBe(5)
      expect(useUi.getState().selected.nodes.length).toBe(1)
      expect(useUi.getState().selected.nodes[0]).not.toBe('b2')
    })

    it('a cut pasted back into the diagram it was cut from keeps its ids', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('x', { ctrl: true })
      expect(drawn().nodes.length).toBe(3)
      const marks = pasteFrom(copiedInTab.current()?.text ?? '')
      expect(marks.prevented).toBe(true)
      expect(drawn().nodes.some((one) => one.id === 'b2')).toBe(true)
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
    })

    it('a cut block of a custom type keeps its id too, once its type has been checked', async () => {
      const ledger = { type: 'ledger', label: 'Ledger', colour: '#0e9f8a', category: 'Data', extends: 'database' }
      const { model } = useDiagram.getState()
      const nodes = model.nodes.map((one) => (one.id === 'b2' ? { ...one, type: 'ledger' } : one))
      useDiagram.setState({ model: { ...model, nodes, blocks: [ledger], blockShapes: { ledger: 'pill' } } })
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('x', { ctrl: true })
      const count = drawn().nodes.length
      pasteFrom(copiedInTab.current()?.text ?? '')
      await vi.waitFor(() => expect(drawn().nodes).toHaveLength(count + 1))
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
      expect(drawn().blocks).toEqual([ledger])
    })

    it('blocks copied in another tab get new ids, even where the ids of a cut are free', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      press('x', { ctrl: true })
      pasteFrom((copiedInTab.current()?.text ?? '').replace('Block b2', 'Billing'))
      expect(drawn().nodes.find((one) => one.name === 'Billing')?.id).not.toBe('b2')
    })

    it('the menu’s cut and paste keep the ids too, at the point given', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      cutSelection()
      expect(drawn().nodes.some((one) => one.id === 'b2')).toBe(false)
      pasteBlocks(flowMock.flow as unknown as ReactFlowInstance, readClipboard(copiedInTab.current()?.text ?? '')!, { x: 40, y: 60 })
      expect(useUi.getState().selected.nodes).toEqual(['b2'])
      expect(drawn().layout['b2']).toMatchObject({ x: 40, y: 60 })
    })

    it('text that is not ours is left to the browser', () => {
      const marks = pasteFrom('just words')
      expect(marks.prevented).toBe(false)
      expect(drawn().nodes.length).toBe(4)
    })

    it('a paste with nothing on the clipboard pastes nothing', () => {
      const marks = pasteFrom(null)
      expect(marks.prevented).toBe(false)
      expect(drawn().nodes.length).toBe(4)
    })

    it('nothing is pasted on a surface that manages its own keys, into a field, into the overview, or into what is only looked at', () => {
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      const text = copiedInTab.current()?.text ?? ''
      pasteFrom(text, new StubElement(['[role="tree"]']))
      pasteFrom(text, new StubElement(['input']))
      useUi.setState({ overview: true })
      pasteFrom(text)
      useUi.setState({ overview: false, viewOnly: true })
      pasteFrom(text)
      expect(drawn().nodes.length).toBe(4)
    })

    it('a paste whose reading throws says so, and nothing is pasted or held back', () => {
      vi.mocked(clipboardToPaste).mockImplementationOnce(() => {
        throw new RangeError('too deeply nested')
      })
      const marks = pasteFrom('{"app":"sruja:blocks","version":1}')
      expect(marks.prevented).toBe(false)
      expect(drawn().nodes.length).toBe(4)
      expect(useUi.getState().toasts[0]).toMatchObject({
        tone: 'error',
        message: 'The clipboard could not be read.',
        detail: 'What was pasted is too deeply nested to open.',
      })
    })
  })

  describe('the keys of a presentation', () => {
    const onStage = (index: number): void => useUi.setState({ presenting: { flowId: 'f1', index, away: null } })
    const at = (): number | undefined => useUi.getState().presenting?.index

    it('Escape leaves the talk', () => {
      onStage(0)
      press('Escape')
      expect(useUi.getState().presenting).toBeNull()
    })

    it('the right arrow, Enter and PageDown go on', () => {
      onStage(0)
      press('ArrowRight')
      expect(at()).toBe(1)
      onStage(0)
      press('Enter')
      expect(at()).toBe(1)
      onStage(0)
      press('PageDown')
      expect(at()).toBe(1)
    })

    it('Space plays or pauses, and does not go on', () => {
      onStage(0)
      const marks = press(' ')
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: true })
      press(' ')
      expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: false })
    })

    it('Space on a button of the bar presses the button, and does not play', () => {
      onStage(0)
      press(' ', { target: new StubElement(['button']) })
      expect(at()).toBe(0)
      expect(useUi.getState().presenting?.playing).toBeUndefined()
    })

    it('Space held down does not toggle the talk again', () => {
      onStage(0)
      press(' ')
      expect(useUi.getState().presenting).toMatchObject({ playing: true })
      const marks = press(' ', { repeat: true })
      expect(marks.prevented).toBe(true)
      expect(useUi.getState().presenting).toMatchObject({ playing: true })
    })

    it('the left arrow and PageUp go back; Home and End go to the first and the last step', () => {
      onStage(1)
      press('ArrowLeft')
      expect(at()).toBe(0)
      onStage(1)
      press('PageUp')
      expect(at()).toBe(0)
      onStage(1)
      press('Home')
      expect(at()).toBe(0)
      press('End')
      expect(at()).toBe(2)
    })

    it('A toggles the whole architecture without changing the current step', () => {
      onStage(1)
      usePresentFocus.getState().showFull(false)
      press('a')
      expect(usePresentFocus.getState().full).toBe(true)
      press('A')
      expect(usePresentFocus.getState().full).toBe(false)
      expect(at()).toBe(1)
    })

    it('f turns the following camera off and on again', () => {
      onStage(0)
      press('f')
      expect(useUi.getState().followCamera).toBe(false)
      press('F')
      expect(useUi.getState().followCamera).toBe(true)
    })

    it('a key in a field, on a control, or held with a chord, is not taken for the talk', () => {
      onStage(0)
      press(' ', { target: new StubElement(['input']) })
      expect(at()).toBe(0)
      press(' ', { target: new StubElement(['button']) })
      expect(at()).toBe(0)
      press(' ', { meta: true })
      expect(at()).toBe(0)
      press('k', { ctrl: true })
      expect(useUi.getState().searchOpen).toBe(false)
    })

    it('a chord while a talk is on changes nothing behind it', () => {
      onStage(0)
      press('d', { ctrl: true })
      expect(drawn().nodes.length).toBe(4)
      expect(useUi.getState().quickAdd).toBeNull()
    })
  })

  describe('the listeners the hook puts on the page', () => {
    it('leave the page with the hook', () => {
      expect(documentListeners.get('keydown')).toBeDefined()
      expect(windowListeners.get('paste')).toBeDefined()
      expect(windowListeners.get('blur')).toBeDefined()
      expect(documentListeners.get('pointermove')).toBeDefined()
      expect(documentListeners.get('pointerdown')).toBeDefined()
      reactMock.cleanups.at(-1)?.()
      expect(documentListeners.get('keydown')).toBeUndefined()
      expect(windowListeners.get('paste')).toBeUndefined()
      expect(windowListeners.get('blur')).toBeUndefined()
      expect(documentListeners.get('pointermove')).toBeUndefined()
      expect(documentListeners.get('pointerdown')).toBeUndefined()
    })
  })

  describe('copySelection and showPasted, called straight', () => {
    it('a copy of nothing puts nothing on the clipboard of the tab', () => {
      copySelection()
      expect(copiedInTab.current()).toBeNull()
    })

    it('a copy that reaches the system clipboard is known to have reached it', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } })
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      await settle()
      expect(copiedInTab.current()?.reachedSystem).toBe(true)
    })

    it('a copy the system clipboard refuses still works inside the tab', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('refused')) } })
      useUi.setState({ selected: { nodes: ['b2'], edges: [] } })
      copySelection()
      await settle()
      expect(copiedInTab.current()?.reachedSystem).toBe(false)
      expect(copiedInTab.current()?.text).toContain('Block b2')
    })

    it('selects what was pasted, and fits the view only when it is off screen', () => {
      const fitting: unknown[] = []
      const flow = {
        fitView: (options: unknown) => fitting.push(options),
        getZoom: () => 1,
        getNodesBounds: () => ({ x: 4000, y: 4000, width: 10, height: 10 }),
        getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      } as unknown as ReactFlowInstance
      showPasted(flow, ['b1'], ['e1'])
      expect(useUi.getState().selected.nodes).toEqual(['b1'])
      expect(useUi.getState().selected.edges).toEqual(['e1'])
      // With no canvas to measure against, nothing counts as off screen.
      expect(fitting.length).toBe(0)
      documentFinds['.react-flow'] = { clientWidth: 800, clientHeight: 600 }
      showPasted(flow, ['b1'], [])
      expect(fitting.length).toBe(1)
    })

    it('nothing is fitted when nothing was pasted', () => {
      const fitting: unknown[] = []
      const flow = { fitView: (options: unknown) => fitting.push(options), getZoom: () => 1 } as unknown as ReactFlowInstance
      documentFinds['.react-flow'] = { clientWidth: 800, clientHeight: 600 }
      showPasted(flow, [], [])
      expect(fitting.length).toBe(0)
    })

    it('allows a smaller zoom below the manual limit, when it fits what was pasted', () => {
      // The view a whole fit can leave at 16 per cent, from a diagram wider than the canvas.
      documentFinds['.react-flow'] = { clientWidth: 800, clientHeight: 600 }
      const fitting: unknown[] = []
      const flow = {
        fitView: (options: unknown) => fitting.push(options),
        getZoom: () => 0.16,
        getNodesBounds: () => ({ x: 4000, y: 4000, width: 10, height: 10 }),
        getViewport: () => ({ x: 0, y: 0, zoom: 0.16 }),
      } as unknown as ReactFlowInstance
      showPasted(flow, ['b1'], [])
      expect(fitting).toEqual([{ nodes: [{ id: 'b1' }], padding: 80, minZoom: 0, maxZoom: 0.16, duration: 300 }])
    })
  })
})
