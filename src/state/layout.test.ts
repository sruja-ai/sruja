import { afterEach, describe, expect, it, vi } from 'vitest'
import { noRoomForPanels, paletteLooks, phoneWindow } from './layout.ts'

afterEach(() => vi.unstubAllGlobals())

// The window, as far as the layout asks of it: whether it is too narrow for both panels.
function windowNarrow(narrow: boolean) {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: narrow }) })
}

describe('whether the window has room for both panels', () => {
  it('is asked of the window each time, and not once: start-up reads it when the saved diagram has come in', () => {
    windowNarrow(false)
    expect(noRoomForPanels()).toBe(false)

    // The window was made narrower in the meantime.
    windowNarrow(true)
    expect(noRoomForPanels()).toBe(true)
  })
})

describe('whether the window is phone-sized', () => {
  it('asks whether the window is under 600 wide', () => {
    const queries: string[] = []
    vi.stubGlobal('window', {
      matchMedia: (query: string) => {
        queries.push(query)
        return { matches: query === '(max-width: 599px)' }
      },
    })

    expect(phoneWindow()).toBe(true)
    expect(queries).toEqual(['(max-width: 599px)'])
  })
})

describe('how the blocks panel shows its blocks', () => {
  // Three windows: with room for everything; 1440 wide or narrower, where names beside the diagram and the review leave too
  // little of the canvas; and too narrow for two panels at all.
  const wide = { narrow: false, tight: false }
  const laptop = { narrow: false, tight: true }
  const phone = { narrow: true, tight: true }
  // Nothing set by the person, with the right panel open.
  const nothingSet = { compact: false, namesByHand: false, panelOpen: true, mapByHand: false }

  it('is with their names where there is room, with the right panel open or closed', () => {
    expect(paletteLooks(wide, nothingSet)).toBe('names')
    expect(paletteLooks(wide, { ...nothingSet, panelOpen: false })).toBe('names')
  })

  it('is icons only while the right panel is open in a window 1440 wide or narrower, and names again with it closed', () => {
    expect(paletteLooks(laptop, nothingSet)).toBe('icons')
    expect(paletteLooks(laptop, { ...nothingSet, panelOpen: false })).toBe('names')
  })

  it('is with their names in such a window once the person has asked for them', () => {
    expect(paletteLooks(laptop, { ...nothingSet, namesByHand: true })).toBe('names')
  })

  it('is icons only where the person set the panel to icons, whatever the window', () => {
    expect(paletteLooks(wide, { ...nothingSet, compact: true })).toBe('icons')
    expect(paletteLooks(laptop, { ...nothingSet, compact: true, namesByHand: true })).toBe('icons')
  })

  // The panel is put away in such a window until the person asks for it; opened, it floats a little
  // over the drawing, and a block has to be findable there without knowing the icons (P1.2). The
  // names are the narrow window's own default now, so the map's ask reads against the rail's.
  it('is with their names in a window too narrow for two panels, once the person has opened the panel', () => {
    expect(paletteLooks(phone, nothingSet)).toBe('names')
    expect(paletteLooks(phone, { ...nothingSet, panelOpen: false })).toBe('names')
    // The rail stays for the person who set the panel to icons.
    expect(paletteLooks(phone, { ...nothingSet, compact: true })).toBe('icons')
    // The rail there is for the visit alone: folding it in a narrow window does not fold it in a
    // wide one afterwards (the PR review).
    expect(paletteLooks(phone, { ...nothingSet, narrowRail: true })).toBe('icons')
    expect(paletteLooks(wide, { ...nothingSet, narrowRail: true })).toBe('names')
  })

  it('is with the whole tree in a window too narrow for two panels once the map is asked for from the rail', () => {
    // The rail's own button asks for the whole map in a window that would keep it a rail: the tree
    // is what shows then, over the rail's ask — the narrow rail's, and the compact setting's kept
    // from a past visit alike. In a wider window the ask says nothing.
    expect(paletteLooks(phone, { ...nothingSet, narrowRail: true, mapByHand: true })).toBe('names')
    expect(paletteLooks(phone, { ...nothingSet, compact: true, mapByHand: true })).toBe('names')
    expect(paletteLooks(laptop, { ...nothingSet, mapByHand: true })).toBe('icons')
    expect(paletteLooks(wide, { ...nothingSet, mapByHand: true })).toBe('names')
  })
})
