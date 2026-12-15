import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'
// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { ShareSheet, withAuth } from './ShareDialog.tsx'
import type { ShareSheet as Sheet } from './share.ts'
import { worksUntil } from './share.ts'

/*
 * The sheet is drawn once, the way a server draws a page, in each state it can be in. What it says and what it offers
 * is read from the markup; what it does when pressed is asked of the store, and is tried out there.
 */

const actions = { make: () => undefined, makeTeam: () => undefined, setMode: () => undefined, setTeamTitle: () => undefined, setTeamDays: () => undefined, copy: () => undefined, askToStop: () => undefined, keep: () => undefined, stop: () => undefined, download: () => undefined, close: () => undefined }
const LINK = 'https://sruja-ai.github.io/#s=abcdefghijklmnop&k=kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk'
const UNTIL = '2027-12-12T09:30:00.000Z'
const NOW = Date.UTC(2026, 11, 12, 9)

const standing: Sheet = { check: 'none', link: null, tooLarge: false, doing: 'nothing', ready: true, trouble: null, copying: 'idle', stopping: false, canTeam: true, teamReady: true, mode: 'link' as const }

const draw = (sheet: Partial<Sheet>, withCheck = false) => renderToStaticMarkup(<ShareSheet sheet={{ ...standing, ...sheet }} actions={actions}>{withCheck ? <div data-the-check="" /> : undefined}</ShareSheet>)

/** The words of the sheet, as one would read them: what stands between its tags, each button on a line of its own. Nothing here is cleaned for use — it is only read. */
const words = (html: string) =>
  html
    .split(/<button\b[^>]*>/)
    .join('\n')
    .split(/<[^>]+>/)
    .join(' ')
    .replace(/[ \t]+/g, ' ')
const offered = (html: string) => [...html.slice(html.indexOf('class="dialog__actions"')).matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)].map(([, attributes, inside]) => [(inside ?? '').split(/<[^>]+>/).join(''), /\bdisabled=""/.test(attributes ?? '')] as [string, boolean])

/** What the sheet offers, by what it says on its buttons. */
const says = (html: string) => offered(html).map(([text]) => text)

/** A day in the words this browser uses for one. */
const day = (at: string) => new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

describe('when a link stops working, in words', () => {
  it('says until when, while it still does', () => {
    expect(worksUntil(UNTIL, NOW)).toBe(`This link works until ${day(UNTIL)}.`)
  })

  it('says it has, once it has', () => {
    expect(worksUntil(UNTIL, Date.parse(UNTIL) + 1)).toBe(`This link stopped working on ${day(UNTIL)}.`)
  })

  it('says nothing of a time that is not one', () => {
    expect(worksUntil('', NOW)).toBe('')
  })
})

describe('the sheet for sharing a diagram', () => {
  it('says what a link does, and that the diagram is sealed before it leaves', () => {
    const said = words(draw({}))

    expect(said).toContain('Share a link')
    expect(said).toContain('Anyone with the link')
    expect(said).toContain('Encrypted before it leaves this browser')
    expect(said).toContain('Only my team')
    expect(said).toContain('We can read that one')
  })

  it('offers to make a link before there is one', () => {
    expect(says(draw({}))).toEqual(['Cancel', 'Make a link'])
  })

  it('shows the check of a person only where the service asks for it, and only while there is something to ask it for', () => {
    const key = '0x4AAA'

    expect(draw({ check: key }, true)).toContain('data-the-check')
    expect(draw({}, true)).not.toContain('data-the-check')
    // A link that is up to date needs no proof: there is nothing to send.
    expect(draw({ check: key, link: { url: LINK, until: UNTIL, changed: false } }, true)).not.toContain('data-the-check')
    expect(draw({ check: key, link: { url: LINK, until: UNTIL, changed: true } }, true)).toContain('data-the-check')
  })

  it('waits for the proof of a person before a link can be made', () => {
    expect(offered(draw({ ready: false }))).toEqual([
      ['Cancel', false],
      ['Make a link', true],
    ])
  })

  it('shows a link once made, and offers to copy it', () => {
    const html = draw({ link: { url: LINK, until: UNTIL, changed: false } })

    expect(html).toContain(`value="${LINK.replace(/&/g, '&amp;')}"`)
    expect(offered(html)).toEqual([
      ['Stop sharing', false],
      ['Copy link', false],
      ['Done', false],
    ])
    expect(words(html)).toContain(`This link works until ${day(UNTIL)}.`)
  })

  it('says the diagram has changed since the link was made, and offers to bring the link up to date', () => {
    const html = draw({ link: { url: LINK, until: UNTIL, changed: true } })

    expect(words(html)).toContain('The diagram has changed since this link was made.')
    expect(says(html)).toEqual(['Stop sharing', 'Copy link', 'Update link'])
  })

  it('says a link has stopped working, and still offers to make it work again', () => {
    const html = draw({ link: { url: LINK, until: '2026-12-11T09:30:00.000Z', changed: true } })

    expect(words(html)).toContain(`This link stopped working on ${day('2026-12-11T09:30:00.000Z')}.`)
    expect(says(html)).toContain('Update link')
  })

  it('asks before a link is stopped, with keeping it offered first', () => {
    const html = draw({ link: { url: LINK, until: UNTIL, changed: false }, stopping: true })

    expect(words(html)).toContain('Stop this link? Anyone who has it will no longer be able to open the diagram.')
    const buttons = offered(html)
    expect(buttons).toEqual([
      ['Keep it', false],
      ['Stop the link', false],
    ])
    expect(html).toMatch(/<button[^>]*button--danger[^>]*>Stop the link/)
  })

  it('says why the last ask came to nothing, and is heard as it changes', () => {
    const html = draw({ check: '0x4AAA', ready: false, trouble: 'The check that a person asked did not hold. Try once more.' })

    expect(words(html)).toContain('The check that a person asked did not hold. Try once more.')
    expect(html).toMatch(/role="status"[^>]*>The check that a person asked/)
  })

  it('says when the diagram is larger than a link can hold, and offers the file instead', () => {
    const html = draw({ tooLarge: true })

    expect(words(html)).toContain('This diagram is larger than a link can hold. Download it and send the file instead.')
    expect(says(html)).toEqual(['Download the file', 'Close'])
  })

  it('says when the service could not be asked at all, and offers nothing else', () => {
    const html = draw({ check: 'no-answer', trouble: 'The share service did not answer. Nothing was sent.' })

    expect(words(html)).toContain('The share service did not answer. Nothing was sent.')
    expect(says(html)).toEqual(['Close'])
  })

  it('says a link is on the clipboard, or that the browser would not put it there', () => {
    const link = { url: LINK, until: UNTIL, changed: false }

    expect(words(draw({ link, copying: 'copied' }))).toContain('The link is on the clipboard. Paste it anywhere.')
    expect(says(draw({ link, copying: 'copied' }))).toContain('Copied')
    expect(words(draw({ link, copying: 'refused' }))).toContain('The browser would not let the link be copied. Select it in the box and copy it yourself.')
  })

  it('says what it is doing while it does it, and lets nothing else be asked', () => {
    const sending = draw({ doing: 'sending' })

    expect(offered(sending)).toEqual([
      ['Cancel', true],
      ['Sending…', true],
    ])

    const ending = draw({ link: { url: LINK, until: UNTIL, changed: false }, doing: 'ending' })

    expect(offered(ending)).toEqual([
      ['Stop sharing', true],
      ['Copy link', false],
      ['Stopping…', true],
    ])
  })
})

describe('what the sheet says of the comments a link carries', () => {
  it('says how many comments go with the link, and that a comment carries a name', () => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([node('db1', 'database')], [], [], undefined) })
    useDiagram.getState().addComment('db1', 'Asha', 'Do we need a read replica before launch?')
    useDiagram.getState().addComment('db1', 'Dev', 'The vendor guarantees failover, so no.')

    const said = words(draw({}))

    expect(said).toContain('2 comments go with the link.')
    expect(said).toContain('A comment carries the name of whoever wrote it.')
  })

  it('says nothing of comments where the diagram has none', () => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: model([node('db1', 'database')]) })

    expect(words(draw({}))).not.toContain('comments go with the link')
  })
})

describe('the two modes', () => {
  it('are on offer only where Firebase is in the build', () => {
    const withTeam = draw({ canTeam: true, teamReady: true, mode: 'link' })
    expect(withTeam).toContain('Anyone with the link')
    expect(withTeam).toContain('Only my team')
    expect(withTeam).toContain('share-mode-team')

    const without = draw({ canTeam: false, teamReady: false })
    expect(without).not.toContain('Only my team')
  })

  it('turn team mode off for a personal account, and say why', () => {
    const personal = draw({ canTeam: true, teamReady: false })
    expect(personal).toContain('share-mode-team')
    expect(personal).toContain('Personal accounts cannot')
    expect(personal).toContain('disabled')
  })

  // A Workspace whose confirm did not go through is not a personal account: what is said under the
  // choice is what became of the confirm, and where the try again stands.
  it('say what became of the confirm where it failed, and not that personal accounts cannot', () => {
    const unsure = draw({ canTeam: true, teamReady: false, workspaceUnsure: true })
    expect(unsure).toContain('could not confirm your Workspace')
    expect(unsure).not.toContain('Personal accounts cannot')
  })

  it('asks for a title and a lifetime when the mode is team', () => {
    const team = draw({ canTeam: true, teamReady: true, mode: 'team', teamDays: 90 })
    expect(team).toContain('share-title')
    expect(team).toContain('share-days')
    expect(team).toContain('90 days')
    expect(team).toContain('90 days by default')
  })

  // A choice is not a field of its own: the round choice stands at the left and its words beside it, the name on one
  // line and what it means under it, with no dash of its own. How it is laid out is in the sheet, read as text.
  it('stand as a row, the choice at the left and its words beside it, and say what they mean without a dash', () => {
    const [sheet] = Object.values(import.meta.glob<string>('./panels.css', { eager: true, query: '?raw', import: 'default' }))
    const withTeam = draw({ canTeam: true, teamReady: true, mode: 'link' })

    // The class of a field is the one that stacks a label over its control; a choice is laid out its own way.
    expect(withTeam).not.toMatch(/<label class="field"/)
    expect(withTeam).toContain('class="share__mode"')
    expect(withTeam).toMatch(/share__mode-words/)
    // What a choice means is said in its own words, and not as a tail hung on its name with a dash.
    const said = words(withTeam)
    expect(said).not.toMatch(/— (e|E)ncrypted/)
    expect(said).not.toMatch(/— (s|S)tored/)

    // The choice is a row: the radio at the left, and the words a column of their own beside it.
    expect(sheet).toMatch(/\.share__mode\s*\{[^}]*?flex-direction:\s*row/s)
    expect(sheet).toMatch(/\.share__mode-words\s*\{[^}]*?flex-direction:\s*column/s)
  })
})

describe('following the sign-in', () => {
  it('unlocks team links for a Workspace account, the moment it is known', () => {
    const sheet = { ...standing, canTeam: true, teamReady: false }
    const followed = withAuth(sheet, { hd: 'example.com' }, true)
    expect(followed.teamReady).toBe(true)
    expect(followed.canTeam).toBe(true)
  })

  it('keeps team links off for a personal account, and when signed out', () => {
    const sheet = { ...standing, canTeam: true, teamReady: true }
    expect(withAuth(sheet, { hd: null }, true).teamReady).toBe(false)
    expect(withAuth(sheet, null, true).teamReady).toBe(false)
    expect(withAuth(sheet, { hd: 'example.com' }, false).canTeam).toBe(false)
  })

  it('says the confirm failed where the sign-in says so, and not where the claims know the Workspace', () => {
    const sheet = { ...standing, canTeam: true, teamReady: false }
    expect(withAuth(sheet, { hd: null, sessionFailed: true }, true).workspaceUnsure).toBe(true)
    // A Workspace the claims still know is not doubted: team links work with it.
    expect(withAuth(sheet, { hd: 'example.com', sessionFailed: true }, true).workspaceUnsure).toBe(false)
    expect(withAuth(sheet, { hd: null }, true).workspaceUnsure).toBe(false)
  })

  // How the sheet comes to hear of a sign-in at all — the sheet may be open before Firebase has brought the user
  // back — happens in a page, which a server that draws one once has none of. So the wiring is read from the source,
  // as the review's cards are: the sheet subscribes, and every change of who is in is put through `withAuth`.
  it('is followed while the sheet stands open, not only when it opens', () => {
    const [dialog] = Object.values(import.meta.glob<string>('./ShareDialog.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(dialog).toMatch(/firebaseAuth\(\)\.whenChanged\(\(who\) =>[\s\S]*?withAuth\(sheet, who, firebaseAuth\(\)\.available\)/)
  })
})
