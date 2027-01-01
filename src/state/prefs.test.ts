import { describe, expect, it } from 'vitest'
import { rememberBoot } from '../i18n/boot.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { draftView } from '../mcp/draftView.ts'
import { prefsOf, uiPrefsOf } from './prefs.ts'
import { startupPrefs } from './startupPrefs.ts'
import { useUi } from './ui.ts'

describe('the preferences kept from one visit to the next', () => {
  // What a first visit starts from in a window with room for both panels.
  const first = {
    theme: 'system',
    locale: 'en',
    paletteOpen: false,
    panelOpen: true,
    panelsChosen: { palette: false, panel: false },
    paletteCompact: false,
    recent: [],
    legendInExport: true,
    miniMapShown: false,
    cleared: [],
    author: '',
    tourOffered: false,
    seenDiagrams: [],
    mapFolded: {},
  }

  it('are as they are on a first visit, when nothing was kept', () => {
    expect(uiPrefsOf({})).toEqual(first)
  })

  it('put both panels away on a first visit in a window too narrow for them beside the canvas', () => {
    expect(uiPrefsOf({}, true)).toEqual({ ...first, paletteOpen: false, panelOpen: false })
  })

  it('keep what the person showed or hid by hand, whatever window they come back to', () => {
    const kept = prefsOf({ ...useUi.getState(), paletteOpen: true, panelOpen: false, panelsChosen: { palette: true, panel: true } })

    expect(uiPrefsOf(kept, true)).toMatchObject({ paletteOpen: true, panelOpen: false, panelsChosen: { palette: true, panel: true } })
    // A window with room for both does not bring back one that was put away by hand.
    expect(uiPrefsOf(kept)).toMatchObject({ paletteOpen: true, panelOpen: false })
  })

  it('do not keep a panel the person has said nothing about, so that it goes on following the window', () => {
    // Put away by the app, in a narrow window.
    const kept = prefsOf({ ...useUi.getState(), paletteOpen: false, panelOpen: true, panelsChosen: { palette: false, panel: false } })

    expect(kept.paletteOpen).toBeUndefined()
    expect(kept.panelOpen).toBeUndefined()
    expect(uiPrefsOf(kept, true)).toMatchObject({ paletteOpen: false, panelOpen: false, panelsChosen: { palette: false, panel: false } })
    expect(uiPrefsOf(kept)).toMatchObject({ paletteOpen: false, panelOpen: true })
  })

  it('are read back as they were kept, the small map among them, and the key to the diagram among none of them', () => {
    const kept = prefsOf({ ...useUi.getState(), theme: 'dark', legendShown: true, miniMapShown: true, recent: ['database'] })

    expect(uiPrefsOf(kept)).toMatchObject({ theme: 'dark', miniMapShown: true, recent: ['database'] })
    // A visit starts with the key to the diagram closed, whatever the last one left showing.
    expect(kept).not.toHaveProperty('legendShown')
  })

  it('keep which challenges were cleared, and read them back', () => {
    const kept = prefsOf({ ...useUi.getState(), cleared: ['one-of-everything'] })

    expect(uiPrefsOf(kept).cleared).toEqual(['one-of-everything'])
    expect(uiPrefsOf({}).cleared).toEqual([])
  })

  it('read back a cleared list that was damaged in storage without breaking: a wrong shape is empty, and only names are kept', () => {
    expect(uiPrefsOf({ cleared: 'oops' as never }).cleared).toEqual([])
    expect(uiPrefsOf({ cleared: ['a', 3, 'b'] as never }).cleared).toEqual(['a', 'b'])
  })

  it('keep which rows each system folds away in its map, and read them back', () => {
    const kept = prefsOf({ ...useUi.getState(), mapFolded: { s1: ['x'] } })

    expect(kept.mapFolded).toEqual({ s1: ['x'] })
    expect(uiPrefsOf(kept).mapFolded).toEqual({ s1: ['x'] })
  })

  it('read no folded rows when nothing was kept of them, or what was kept is not a list of names', () => {
    expect(uiPrefsOf({}).mapFolded).toEqual({})
    expect(uiPrefsOf({ mapFolded: 'oops' as never }).mapFolded).toEqual({})
  })

  it('keeps the chosen language, and reads an unsupported or damaged value as English', () => {
    useLocale.setState({ locale: 'es' })
    const kept = prefsOf(useUi.getState())

    expect(uiPrefsOf(kept).locale).toBe('es')
    expect(uiPrefsOf({ locale: 'fr' as never }).locale).toBe('en')
    expect(uiPrefsOf({ locale: 3 as never }).locale).toBe('en')
  })

  it('start under the language the page booted in, a query and a saved choice each way round', () => {
    // A saved English cannot overwrite what ?lang=es asked for, and a saved Spanish stands down to a page that booted English.
    rememberBoot({ locale: 'es', fromQuery: true })
    try {
      expect(startupPrefs({ locale: 'en' })).toMatchObject({ locale: 'es', theme: 'system' })
      rememberBoot({ locale: 'en', fromQuery: false })
      expect(startupPrefs({ locale: 'es' })).toMatchObject({ locale: 'en' })
    } finally {
      rememberBoot({ locale: 'en', fromQuery: false })
    }
    // Every other kept preference still comes back beside the boot language.
    expect(startupPrefs({ theme: 'dark', recent: ['database'] })).toMatchObject({ theme: 'dark', recent: ['database'], locale: 'en' })
  })

  it('remember a challenge as cleared once, and say so only the first time', () => {
    useUi.setState({ cleared: [] })

    expect(useUi.getState().markCleared('a')).toBe(true)
    expect(useUi.getState().markCleared('a')).toBe(false)
    expect(useUi.getState().cleared).toEqual(['a'])
    useUi.setState({ cleared: [] })
  })

  it('goes both ways for every one of them, so none is kept without being read back, or the other way round', () => {
    // Once both panels have been decided by hand. Whether they have is read back from what was kept, not kept itself.
    const decided = { ...useUi.getState(), panelsChosen: { palette: true, panel: true } }
    const kept = Object.keys(prefsOf({ ...decided, recent: [] })).sort()

    expect(Object.keys(uiPrefsOf(prefsOf(decided))).filter((name) => name !== 'panelsChosen').sort()).toEqual(kept)
    expect(kept).toHaveLength(13)
  })
})

describe('what is kept for one visit alone', () => {
  it('is the names asked for in a window that folds the blocks panel away: each visit starts with the panel following the window', () => {
    const kept = prefsOf({ ...useUi.getState(), paletteNamesByHand: true })

    expect(Object.keys(kept)).toEqual(['theme', 'locale', 'paletteOpen', 'panelOpen', 'paletteCompact', 'recent', 'legendInExport', 'miniMapShown', 'cleared', 'author', 'tourOffered', 'seenDiagrams', 'mapFolded'])
    expect(Object.keys(uiPrefsOf(kept))).not.toContain('paletteNamesByHand')
  })
})

describe('the name of whoever comments', () => {
  it('is kept between visits, and given back', () => {
    useUi.setState({ author: 'Asha' })

    const kept = prefsOf(useUi.getState())
    expect(kept.author).toBe('Asha')

    // And on the next visit, the name comes back with the rest.
    useUi.setState(uiPrefsOf({ ...kept }, false))
    expect(useUi.getState().author).toBe('Asha')
  })
})

it.each([true, false, undefined])('preserves panel choices (%s) when opening an AI draft', open => {
  const ui = { ...useUi.getState(), ...uiPrefsOf({ panelOpen: open, paletteOpen: open }), reviewMarks: true }
  const view = { ...ui, ...draftView(ui) }
  expect(view).toMatchObject({ reviewMarks: false, reviewMarksFromLink: true, panelOpen: open ?? false, paletteOpen: open ?? false })
  expect(prefsOf(view)).toEqual(prefsOf(ui))
})
