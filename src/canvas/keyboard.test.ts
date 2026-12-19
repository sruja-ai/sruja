import { describe, expect, it } from 'vitest'
import { editsTheDiagram } from './keyboard.ts'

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
      expect(keys).toMatch(/if \(ui\.viewOnly && editsTheDiagram\(event\)\) return/)
      // A chord may copy, and may not cut, double or group.
      expect(keys).toMatch(/key === 'x' && !viewOnly/)
      expect(keys).toMatch(/key === 'd' && !viewOnly/)
      expect(keys).toMatch(/key === 'g' && !viewOnly/)
      // And nothing is pasted.
      expect(keys).toMatch(/if \(useUi\.getState\(\)\.viewOnly\) return\n\s+const clipboard/)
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
      /function inManagedSurface\(target: EventTarget \| null\): boolean \{\s*return target instanceof Element && target\.closest\('\[role="tree"\], \[role="menu"\], \.map-rail'\) !== null/,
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

    expect(quickAdd).toMatch(/const close = \(\) => \{[\s\S]{0,460}?\.app__canvas'\)\?\.focus\(\)[\s\S]{0,160}setQuickAdd\(null\)/)
    // The add itself goes out through the same door: an exit that skips close() would leave the
    // keys on the body again.
    expect(quickAdd).toMatch(/const choose[\s\S]{0,700}?return close\(\)/)
  })
})
