import { describe, expect, it } from 'vitest'
import { installCatalog, translatorFor } from '../i18n/catalog.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { whereItLives as whereItLivesWith } from './whereItLives.ts'

const whereItLives = (told: Parameters<typeof whereItLivesWith>[0]) => whereItLivesWith(told, translatorFor('en'))

/*
 * The line under the name: one short sentence that says where the diagram lives, and what a click
 * on it does. It is worked out from what the app already knows — the file it is linked to, the
 * share it was given, the team link it came from or published, and how the last save went.
 */

/** What the line is told of the open diagram, all of it optional, as the app finds it. */
const told = (over: Partial<Parameters<typeof whereItLivesWith>[0]> = {}) => ({
  saved: 'saved' as const,
  file: null,
  share: null,
  origin: null,
  head: null,
  ...over,
})

describe('where it lives', () => {
  it('says the diagram is only in this browser, and the click opens the Library', () => {
    const said = whereItLives(told())

    expect(said.words).toBe('Only in this browser')
    expect(said.title).toMatch(/Library/)
    expect(said.act).toBe('library')
  })

  it('names the file it is saved to, and the click saves now', () => {
    const said = whereItLives(told({ file: { name: 'orders.json', label: 'this computer', written: true } }))

    expect(said.words).toBe('Saved to "orders.json" on this computer')
    expect(said.title).toMatch(/Ctrl\/Cmd\+S/)
    expect(said.act).toBe('save')
  })

  it('names Drive the same way when the file is there', () => {
    const said = whereItLives(told({ file: { name: 'orders.json', label: 'Google Drive', written: true } }))

    expect(said.words).toBe('Saved to "orders.json" on Google Drive')
  })

  it('says a link, not a save, where the file has not been confirmed to have what is kept now', () => {
    const said = whereItLives(told({ file: { name: 'orders.json', label: 'Google Drive', written: false } }))

    expect(said.words).toBe('Linked to "orders.json" on Google Drive · save to update it')
    expect(said.words).not.toContain('Saved to')
    expect(said.title).toMatch(/Ctrl\/Cmd\+S/)
    expect(said.act).toBe('save')
  })

  it('puts a lost save first, with the way to keep a copy at once', () => {
    const said = whereItLives(told({ saved: 'unsaved', file: { name: 'orders.json', label: 'this computer', written: true } }))

    expect(said.words).toBe('Not saved — download a copy')
    expect(said.act).toBe('download')
  })

  it('says an anonymous link exists, and that the diagram has changed since it was made', () => {
    const shared = whereItLives(told({ share: { changed: false } }))
    expect(shared.words).toBe('Anyone with the link')
    expect(shared.act).toBe('share')

    const changed = whereItLives(told({ share: { changed: true } }))
    expect(changed.words).toBe('Anyone with the link · changed since the link was made')
  })

  it('says the file beside the link, so neither is lost', () => {
    const said = whereItLives(told({ file: { name: 'orders.json', label: 'this computer', written: true }, share: { changed: false } }))

    expect(said.words).toBe('Saved to "orders.json" on this computer · Anyone with the link')
    expect(said.act).toBe('save')
  })

  it('says the file beside the team link’s own state, so a local save never stands in for the team’s answer', () => {
    const said = whereItLives(
      told({ file: { name: 'orders.json', label: 'this computer', written: true }, origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 4 }, changes: 0 }),
    )

    expect(said.words).toBe('Saved to "orders.json" on this computer · Team link · version 4 · the latest')
    expect(said.act).toBe('save')

    const behind = whereItLives(
      told({ file: { name: 'orders.json', label: 'this computer', written: true }, origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 4 }, changes: 3 }),
    )

    expect(behind.words).toBe('Saved to "orders.json" on this computer · Local draft · 3 changes from Team v4')
  })

  it('says a team link with its version, and the changes not yet published', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, changes: 2 }))

    expect(said.words).toBe('Local draft · 2 changes from Team v4')
    expect(said.act).toBe('share')
  })

  it('says the latest where the comparison finds nothing to publish and the service agrees — straight after a publish, there is no such lie', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 4 }, changes: 0 }))

    expect(said.words).toBe('Team link · version 4 · the latest')
  })

  it('says a newer version on the service before anything local, for the publisher as for a copy', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 5 }, changes: 0 }))

    expect(said.words).toBe('Team link · version 4 · version 5 is newer')
    expect(said.act).toBe('latest')
  })

  it('never says the latest of the publisher where the service could not be asked', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: null, changes: 0 }))

    expect(said.words).toBe('Team link · version 4 · no unpublished changes · could not check for a newer version')
    expect(said.act).toBe('share')
  })

  it('still counts the publisher’s own changes where they stand, whatever the service says', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: null, changes: 2 }))

    expect(said.words).toBe('Local draft · 2 changes from Team v4')
  })

  it('names both the draft baseline and the newer publication', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 6 }, changes: 2 }))
    expect(said.words).toBe('Local draft · 2 changes from Team v4 · v6 is newer')
    expect(said.act).toBe('latest')
  })

  it('does not infer unpublished edits from a missing baseline', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 4 } }))
    expect(said.words).toBe('Team link · version 4 · comparison unavailable')
  })

  it('says unpublished changes without a count where the comparison cannot make one', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, changes: 'changed' }))

    expect(said.words).toBe('Local draft · Unpublished changes from Team v4')
  })

  it('never counts changes from a save that did not go out', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, changes: 2, saved: 'unsaved' }))

    expect(said.words).not.toContain('2 changes')
    expect(said.words).toBe('Not saved — download a copy')
  })

  it('says a copy of someone else’s link is behind, and opens the newer one', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 3, own: false }, head: { version: 4 } }))

    expect(said.words).toBe('Copy of version 3 · version 4 is newer')
    expect(said.act).toBe('latest')
  })

  it('says the last known version of a copy, and that it could not be checked', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 3, own: false }, head: null }))

    expect(said.words).toBe('Copy of version 3 · could not check for a newer version')
  })

  it('says a copy that is the latest as what it is', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: false }, head: { version: 4 } }))

    expect(said.words).toBe('Copy of version 4 · the latest')
    expect(said.act).toBe('share')
  })

  it('never says the latest of a copy where the service stands behind what it holds', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: false }, head: { version: 3 } }))

    expect(said.words).toBe('Copy of version 4 · the service says version 3')
    expect(said.act).toBe('share')
  })

  it('never says the latest of the publisher where the service stands behind the record', () => {
    const said = whereItLives(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 3 }, changes: 0 }))

    expect(said.words).toBe('Team link · version 4 · no unpublished changes · the service says version 3')
    expect(said.act).toBe('share')
  })

  it('says a saving in progress as it goes', () => {
    const said = whereItLives(told({ saved: 'saving' }))

    expect(said.words).toBe('Saving…')
  })
})

describe('where it lives in Spanish', () => {
  /** The translator for the pilot's second language, with its catalog installed. */
  const es = () => {
    installCatalog('es', esMessages)
    return translatorFor('es')
  }

  it('translates the local-only line, its compact form and the way back to the Library', () => {
    const said = whereItLivesWith(told(), es())

    expect(said.words).toBe('Solo en este navegador')
    expect(said.compact).toBe('Solo en el navegador')
    expect(said.title).toBe('Abrir la biblioteca')
    expect(said.act).toBe('library')
  })

  it('translates a save going out and one that did not', () => {
    expect(whereItLivesWith(told({ saved: 'saving' }), es()).words).toBe('Guardando…')
    expect(whereItLivesWith(told({ saved: 'unsaved' }), es()).words).toBe('No guardado — descarga una copia')
    expect(whereItLivesWith(told({ saved: 'unsaved' }), es()).title).toBe('Descargar una copia')
  })

  it('leaves a file, a share and a team link as written: they are outside the pilot', () => {
    expect(whereItLivesWith(told({ file: { name: 'orders.json', label: 'this computer', written: true } }), es()).words).toBe(
      'Saved to "orders.json" on this computer',
    )
    expect(whereItLivesWith(told({ origin: { share: 'abcdefghijklmnop', version: 4, own: true }, head: { version: 4 } }), es()).words).toBe(
      'Team link · version 4 · comparison unavailable',
    )
  })
})
