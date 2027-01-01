import { describe, expect, it } from 'vitest'
import { translatorFor } from '../i18n/catalog.ts'
import { moreItems } from './more.ts'
import type { MoreView } from './more.ts'
import { SHORTCUTS, filterShortcuts } from './shortcuts.ts'

describe('the list of shortcuts', () => {
  it('gives every shortcut a way to be found', () => {
    expect(SHORTCUTS.flatMap((group) => group.items).every((shortcut) => shortcut.chords.length > 0 && shortcut.action !== '')).toBe(true)
  })

  it('lists everything when nothing is typed', () => {
    expect(filterShortcuts(SHORTCUTS, '  ')).toEqual(SHORTCUTS)
  })

  it('finds an action by a word in it, in any casing', () => {
    expect(filterShortcuts(SHORTCUTS, 'DUPL')).toEqual([{ title: 'Change the diagram', items: [{ chords: [['Ctrl/Cmd', 'D']], action: 'Duplicate' }] }])
  })

  it('finds a shortcut by a key, and leaves out the groups with nothing in them', () => {
    const groups = filterShortcuts(SHORTCUTS, 'zoom')

    expect(groups).toHaveLength(1)
    expect(groups[0]?.items.map((shortcut) => shortcut.action)).toEqual(['Zoom in', 'Zoom out', 'Zoom to 100 %'])
  })

  it('needs every word to be somewhere in the action or the keys', () => {
    expect(filterShortcuts(SHORTCUTS, 'select box').map((group) => group.items.map((shortcut) => shortcut.action))).toEqual([['Select several with a box']])
    expect(filterShortcuts(SHORTCUTS, 'undo box')).toEqual([])
  })

  // The rows under More are where several keys are now written, since their buttons left the top bar: a row must show the key the keyboard uses.
  it('names the keys the More sheet shows for the same actions, so the two cannot drift apart', () => {
    const keys = new Set(SHORTCUTS.flatMap((group) => group.items).flatMap((shortcut) => shortcut.chords.map((chord) => chord.join('+'))))
    const view: MoreView = { hasLayers: true, layersShown: true, paletteOpen: true, panelOpen: true, theme: 'system', miniMapShown: false, file: null, viewOnly: false }
    const withKeys = moreItems(view, translatorFor('en')).flatMap((section) => section.items).filter((item) => item.shortcut !== undefined)

    expect(withKeys.map((item) => [item.label, item.shortcut])).toEqual([
      ['Download', 'Ctrl/Cmd+S'],
      ['Help and shortcuts', '?'],
    ])
    expect(withKeys.filter((item) => !keys.has(item.shortcut ?? ''))).toEqual([])
  })

  it('describes Enter once for a selected block and F2 as the key that renames', () => {
    const enterItems = SHORTCUTS.flatMap((group) => group.items.map((item) => ({ group: group.title, ...item }))).filter((item) =>
      item.chords.some((chord) => chord.length === 1 && chord[0] === 'Enter'),
    )
    const f2Items = SHORTCUTS.flatMap((group) => group.items.map((item) => ({ group: group.title, ...item }))).filter((item) =>
      item.chords.some((chord) => chord.length === 1 && chord[0] === 'F2'),
    )

    // Enter is listed once for the connect tool, once for presenting, and once for a selected block.
    expect(enterItems).toEqual([
      { group: 'Change the diagram', chords: [['Enter']], action: 'With the connect tool chosen: pick the block chosen, to start or finish the link' },
      { group: 'Move between diagrams', chords: [['Enter']], action: 'With a block selected: open the diagram inside, or rename a block that has nothing inside' },
      { group: 'Present a scenario', chords: [['Click'], ['Enter'], ['→']], action: 'Next step' },
    ])
    // F2 is listed once, for renaming the selected block or writing in a note.
    expect(f2Items).toEqual([
      { group: 'On the canvas', chords: [['F2']], action: 'Rename the block that is selected, or write in a note' },
    ])
  })

  it('lists Space, while presenting, as the key that plays or pauses', () => {
    const spaceItems = SHORTCUTS.flatMap((group) => group.items.map((item) => ({ group: group.title, ...item }))).filter((item) =>
      item.chords.some((chord) => chord.length === 1 && chord[0] === 'Space'),
    )
    expect(spaceItems).toContainEqual({ group: 'Present a scenario', chords: [['Space']], action: 'Play or pause' })
  })
})
