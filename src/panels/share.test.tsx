import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { READER_LIMIT } from '../io/shareProtocol.ts'
import { TEAM_LINKS_KEY, originOf, ownedRecordOf, restoredTeamState, setTeamLinkRecord, teamLinkRecordOf } from '../state/teamLinks.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useTeamHead } from '../state/teamHead.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
// The control draws nothing until the service has answered, so what is drawn here is the link it asks about.
vi.mock('./DirectoryListingControl.tsx', () => ({ DirectoryListingControl: ({ id }: { id: string }) => <div data-listing-of={id} /> }))

import { ShareSheet } from './ShareSheet.tsx'
import { PublishSheet } from './PublishSheet.tsx'
import { HooksBlock } from './LinkSettings.tsx'
import { withAuth, activeUrlOf, publishTeamUpdate, reloadLatestTeam, loadTeamHooks, addChannel, removeChannel, testChannel } from './shareFlows.ts'
import type { ShareSheet as Sheet, TeamHooks } from './share.ts'
import { pendingReaderDraft, shareCopyUrl, worksUntil } from './share.ts'

/*
 * The sheet is drawn once, the way a server draws a page, in each state it can be in. What it says and what it offers
 * is read from the markup; what it does when pressed is asked of the store, and is tried out there.
 */

const actions = { make: () => undefined, makeTeam: () => undefined, setMode: () => undefined, setReaderEmails: () => undefined, setTeamAudience: () => undefined, setTeamTitle: () => undefined, setTeamDays: () => undefined, setTeamNote: () => undefined, publishTeam: () => undefined, reloadLatest: () => undefined, toggleCopyWatch: () => undefined, setHookUrl: () => undefined, addHook: () => undefined, removeHook: () => undefined, testHook: () => undefined, copy: () => undefined, setIncludeEvidence: () => undefined, askToStop: () => undefined, keep: () => undefined, stop: () => undefined, download: () => undefined, linkSettings: () => undefined, shareCopy: () => undefined, close: () => undefined }
const LINK = 'https://sruja-ai.github.io/#s=abcdefghijklmnop&k=kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk'
const UNTIL = '2027-12-12T09:30:00.000Z'
const NOW = Date.UTC(2026, 11, 12, 9)

const standing: Sheet = { check: 'none', link: null, tooLarge: false, doing: 'nothing', ready: true, trouble: null, copying: 'idle', stopping: false, includeEvidence: false, canTeam: true, teamReady: true, mode: 'link' as const }

const signedOutAuth = (): AuthApi => ({
  available: false,
  signInWithGithub: async () => null,
  async signInWithGoogle() {
    return null
  },
  async signOut() {},
  current: () => null,
  async idToken() {
    return null
  },
  whenChanged: () => () => {},
})

const draw = (sheet: Partial<Sheet> = {}, withCheck = false) => renderToStaticMarkup(<ShareSheet sheet={{ ...standing, ...sheet }} actions={actions}>{withCheck ? <div data-the-check="" /> : undefined}</ShareSheet>)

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
  it('asks one thing of the sheet: who is the link for, and says what each answer means', () => {
    const said = words(draw({}))

    expect(said).toContain('Share \u201cUntitled diagram\u201d')
    expect(said).toContain('Anyone with the link')
    expect(said).toContain('Encrypted before it leaves this browser')
    expect(said).toContain('My team')
    expect(said).toContain('We can read it.')
  })

  it('offers to make a link before there is one', () => {
    expect(says(draw({}))).toEqual(['Cancel', 'Make a link'])
  })

  it('asks whether where values came from goes with the copy, only when the copy records any', async () => {
    const entries = new Map<string, string>()
    const storage: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    try {
      vi.stubGlobal('localStorage', storage)
      useDiagramStorage(storage)
      useDiagrams.setState(createDiagramsState(), true)
      useDiagram.setState(createInitialState(), true)
      await useDiagrams.getState().importModel(model([node('svc1', 'service')]), 'Plain')
      expect(words(draw())).not.toContain('Include evidence and where values came from')

      // Where a value came from is only worth asking about when the copy that would be sent records any.
      await useDiagrams.getState().importModel(model([{ ...node('svc1', 'service'), evidence: { instances: { origin: 'inferred', confidence: 0.6 } } }]), 'Recorded')
      const write = vi.spyOn(storage, 'setItem')
      expect(useDiagrams.getState().shareHasEvidence()).toBe(true)
      const html = draw({ includeEvidence: true })
      expect(write).not.toHaveBeenCalled()
      expect(words(html)).toContain('Include evidence and where values came from')
      expect(html).toMatch(/type="checkbox"[^>]*checked=""/)
    } finally {
      useDiagrams.setState(createDiagramsState(), true)
      useDiagram.setState(createInitialState(), true)
      vi.unstubAllGlobals()
    }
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

  it.each<[string, Partial<Sheet>, string]>([
    ['the service has not answered', { check: 'asking', ready: false }, 'Getting ready to make a link…'],
    ['the check of a person is not done', { check: '0x4AAA', ready: false }, 'This will be ready once the check above is done.'],
    ['the check is not done for an update', { check: '0x4AAA', ready: false, link: { url: LINK, until: UNTIL, changed: true } }, 'This will be ready once the check above is done.'],
  ])('says why the button is disabled while %s', (_name, sheet, reason) => {
    const html = draw(sheet, true)
    expect(html).toContain(`<p id="share-wait-reason" class="share__note share__wait" role="status">${reason}</p>`)
    expect(html).toMatch(/<button[^>]*button--primary[^>]*disabled=""[^>]*aria-describedby="share-wait-reason"/)
  })

  it('points to the sign-in note when a team link is what cannot be made', () => {
    const html = draw({ mode: 'team', teamReady: false, teamBlocker: 'check-unfinished' })
    expect(html).toMatch(/<button[^>]*button--primary[^>]*disabled=""[^>]*aria-describedby="share-team-note"/)
    expect(html).toContain('role="status"></p>')
  })

  it('keeps an empty line for the reason once the button is ready', () => {
    const html = draw({})
    expect(html).toContain('<p id="share-wait-reason" class="share__note share__wait" role="status"></p>')
    expect(html).not.toContain('aria-describedby="share-wait-reason"')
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
    expect(html).toMatch(/role="status"><p[^>]*>The check that a person asked/)
  })

  it.each([
    ['a link this browser could not keep', { changed: false }, 'This browser could not keep a note of the link, so it cannot show it again. Copy it now.'],
    ['an update that did not go out', { changed: true }, 'The share service did not answer. Nothing was sent.'],
    ['a link that could not be stopped', { changed: false }, 'The share service did not answer. The link may still work.'],
  ])('says what went wrong with a link on show: %s', (_, { changed }, trouble) => {
    const link = { url: LINK, until: UNTIL, changed }

    expect(draw({ link, trouble })).toContain(`role="status"><p class="share__note is-warning">${trouble}</p>`)
    // The region stands empty until then, so that a screen reader hears what is put in it.
    expect(draw({ link })).toContain('role="status"></div>')
  })

  it('says when the diagram is larger than a link can hold, and offers the file instead', () => {
    const html = draw({ tooLarge: true })

    expect(words(html)).toContain('This diagram is larger than a link can hold. Download it and send the file instead.')
    expect(says(html)).toEqual(['Download the file', 'Close'])
  })

  it('says when the service could not be asked at all, and offers nothing else', () => {
    const html = draw({ check: 'no-answer', trouble: 'The share service did not answer. Nothing was sent.' })

    expect(words(html).split('The share service did not answer. Nothing was sent.')).toHaveLength(2)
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

  it('says that the names of those responsible go with the link, before a new link and before an update', () => {
    const { shareNamesResponsible } = useDiagrams.getState()
    try {
      useDiagrams.setState({ shareNamesResponsible: () => true })
      for (const html of [draw({}), inTeamMode({ team: TEAM_LINK })]) expect(words(html)).toContain('The names of those responsible go with the link.')
      expect(words(draw({ tooLarge: true }))).not.toContain('The names of')
    } finally {
      useDiagrams.setState({ shareNamesResponsible })
    }
  })
})

describe('the two modes', () => {
  it('are on offer only where Firebase is in the build', () => {
    const withTeam = draw({ canTeam: true, teamReady: true, mode: 'link' })
    expect(withTeam).toContain('Anyone with the link')
    expect(withTeam).toContain('My team')
    expect(withTeam).toContain('share-mode-team')

    const without = draw({ canTeam: false, teamReady: false })
    expect(without).not.toContain('My team')
  })

  it('offers only named access for a confirmed personal account and never widens it on account change', () => {
    const personal = withAuth({ ...standing, personalEnabled: true, mode: 'team', teamAudience: 'workspace' }, { hd: null, personalGoogle: true }, true)
    expect(personal.teamReady).toBe(true)
    const account = { hd: null, personalGoogle: true as const }
    expect(withAuth(standing, account, true).teamReady).toBe(false)
    expect(withAuth({ ...standing, team: TEAM_LINK }, account, true).teamReady).toBe(true)
    expect(personal.teamAudience).toBe('named')
    const markup = draw(personal)
    expect(markup).toContain('Only you can open it at first')
    expect(markup).not.toContain('Workspace')
    expect(withAuth(personal, { hd: 'example.com' }, true).teamAudience).toBe('named')
    expect(withAuth(personal, { hd: null, personalGoogle: true, sessionFailed: true }, true).teamReady).toBe(false)
  })

  it.each<[string, Parameters<typeof withAuth>[1], Partial<Sheet>, string]>([
    ['nobody signed in', null, {}, 'Sign in with Google to make team links.'],
    ['a sign-in with no account check', { hd: null }, {}, 'You are signed in, but we cannot tell yet whether this account can make team links. Sign in again to check it.'],
    ['a sign-in with no account check, before the service answers', { hd: null }, { check: 'asking', personalEnabled: undefined }, 'You are signed in, but we cannot tell yet whether this account can make team links. Sign in again to check it.'],
    ['a check that did not finish', { hd: null, sessionFailed: true }, {}, 'You are signed in, but we could not finish checking your account. Sign in again to make team links.'],
    ['a service without personal team links', { hd: null, personalGoogle: true }, { personalEnabled: false }, 'This service requires a Google Workspace account for new team links.'],
  ])('says why My team is off for %s, with the sign-in outside the label', (_name, who, service, note) => {
    const html = draw(withAuth({ ...standing, personalEnabled: true, ...service }, who, true))
    expect(html).toContain(`<p id="share-team-note" class="share__note">${note}</p>`)
    expect(html.match(/<input id="share-mode-team"[^>]*>/)?.[0]).toMatch(/disabled="".*aria-describedby="share-team-note"/)
    expect(html).toContain('data-testid="sign-in"')
    for (const [label] of html.matchAll(/<label\b.*?<\/label>/gs)) expect(label).not.toContain('<button')
    // An anonymous link needs no sign-in.
    expect(offered(html)).toContainEqual(['Make a link', false])
  })

  it.each<[string, Parameters<typeof withAuth>[1], Partial<Sheet>]>([
    ['a Workspace account', { hd: 'example.com' }, {}],
    ['a checked personal account', { hd: null, personalGoogle: true }, {}],
    ['a checked personal account, before the service answers', { hd: null, personalGoogle: true }, { check: 'asking', personalEnabled: undefined }],
  ])('asks for no sign-in from %s', (_name, who, service) => {
    const html = draw(withAuth({ ...standing, personalEnabled: true, ...service }, who, true))
    expect(html).toContain('share-mode-team')
    expect(html).not.toContain('share-team-note')
    expect(html).not.toContain('data-testid="sign-in"')
  })

  it('asks for a title and a lifetime when the mode is team', () => {
    const team = draw({ canTeam: true, teamReady: true, mode: 'team', teamDays: 90 })
    expect(team).toContain('share-title')
    expect(team).toContain('share-days')
    expect(team).toContain('90 days')
    expect(team).toContain('90 days by default')
  })

  // The sign-in stands inside the choice that needs it. While that choice is not the one on offer —
  // the team way waits on the sign-in itself — it stands quieter than the sheet's own primary
  // action. The quieting is Google's own themes, never a fade: a fade dimmed the words below the
  // contrast minimum in the light sheet and washed the standard-colour mark over the dark one.
  it('draw the sign-in quieter where its choice is not the one on offer, and at its full weight where it is', () => {
    const waiting = draw({ canTeam: true, teamReady: false, mode: 'link' })
    expect(waiting).toMatch(/class="share__google is-quiet"/)

    const chosen = draw({ canTeam: true, teamReady: false, mode: 'team' })
    expect(chosen).toContain('class="share__google"')
    expect(chosen).not.toContain('share__google is-quiet')

    // No fade on the branded button; the dark theme draws Google's own dark variant instead.
    const [sheet] = Object.values(import.meta.glob<string>('./sheets.css', { eager: true, query: '?raw', import: 'default' }))
    expect(sheet).not.toMatch(/\.share__google[^{]*\{[^}]*opacity/)
    expect(sheet).toMatch(/\[data-theme='dark'\] \.share__google\.is-quiet\s*\{[^}]*#131314/s)
  })

  // A choice is not a field of its own: the round choice stands at the left and its words beside it, the name on one
  // line and what it means under it, with no dash of its own. How it is laid out is in the sheet, read as text.
  it('stand as a row, the choice at the left and its words beside it, and say what they mean without a dash', () => {
    const [sheet] = Object.values(import.meta.glob<string>('./sheets.css', { eager: true, query: '?raw', import: 'default' }))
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

  it('says where the confirm did not go through, and not where the claims know the Workspace', () => {
    const sheet = { ...standing, canTeam: true, teamReady: false }
    expect(withAuth(sheet, { hd: null, sessionFailed: true }, true).teamBlocker).toBe('check-unfinished')
    // A Workspace the claims still know is not doubted: team links work with it.
    expect(withAuth(sheet, { hd: 'example.com', sessionFailed: true }, true).teamBlocker).toBeNull()
  })

  // How the sheet comes to hear of a sign-in at all — the sheet may be open before Firebase has brought the user
  // back — happens in a page, which a server that draws one once has none of. So the wiring is read from the source,
  // as the review's cards are: the sheet subscribes, and every change of who is in is put through `withAuth`.
  it('is followed while the sheet stands open, not only when it opens', () => {
    const dialog = Object.values(import.meta.glob<string>('./Share{Dialog,Form}.tsx', { eager: true, query: '?raw', import: 'default' })).join('\n')

    expect(dialog).toMatch(/firebaseAuth\(\)\.whenChanged\(\(who\) =>[\s\S]*?withAuth\(sheet, who, firebaseAuth\(\)\.available\)/)
  })
})

const TEAM_ID = 'abcdefghijklmnop'
const TEAM_URL = 'https://sruja-ai.github.io/#s=abcdefghijklmnop'
const TEAM_LINK = { url: TEAM_URL, until: UNTIL, version: 1, publishing: false, conflict: false, note: '', summary: null }

/** The owner's sheet, where a Workspace is in and the team link is this person's own. */
const inTeamMode = (sheet: Partial<Sheet> = {}, lifetime?: 30 | 90 | 365) =>
  renderToStaticMarkup(<PublishSheet lifetime={lifetime} sheet={{ ...standing, canTeam: true, teamReady: true, ...sheet }} actions={actions} />)

describe('the owner\u2019s publish of the next version', () => {
  it('reads Publish update where this sheet\u2019s team link is already there, and stays Make a link where it is not', () => {
    expect(says(inTeamMode({ team: TEAM_LINK }))).toContain('Publish update')
    expect(says(inTeamMode())).not.toContain('Publish update')
    // A copy of someone else's link is not published from: it stays as it is today.
    expect(says(draw({}))).not.toContain('Publish update')
  })

  it('titles the sheet Publish update to the link title when an existing team link is open', () => {
    expect(inTeamMode({ team: TEAM_LINK, teamTitle: 'Orders platform' })).toContain('Publish update to Orders platform')
    expect(inTeamMode({ team: TEAM_LINK, teamTitle: '' })).toContain('Publish update')
    // Where there is no link of one's own there is nothing to publish from: the sheet is not drawn at all.
    expect(inTeamMode({ teamTitle: 'Orders platform' })).toBe('')
  })

  it('offers a Workspace default and explains the first restricted version', () => {
    const workspace = draw({ mode: 'team' })
    expect(workspace).toMatch(/name="share-access"[^>]*checked=""[^>]*>Everyone in my Workspace/)
    expect(workspace).toContain('Anyone signed in to your Workspace can open this link.')
    expect(workspace).toContain('Starts with you alone.')
    expect(workspace).not.toContain('id="share-members"')
    const restricted = draw({ mode: 'team', teamAudience: 'named' })
    expect(restricted).toMatch(/name="share-access"[^>]*checked=""[^>]*>Only people I name/)
    expect(restricted).toContain('Only you can open it at first')
    expect(restricted).toContain('Add members by email')
    expect(restricted).toContain('No email is sent')
    const invalidDraft = draw({ mode: 'team', teamAudience: 'named', readerEmails: 'not-an-email, ben@acme.example' })
    expect(invalidDraft).toContain('Check these addresses · not-an-email')
    const validDraft = draw({ mode: 'team', teamAudience: 'named', readerEmails: 'ben@acme.example, ben@acme.example' })
    expect(validDraft).toContain('1 address ready to confirm after you make the link · 1 repeated')
  })

  it('shows who can open a link before publishing and hides the title after access is lost', () => {
    const sheet = { ...standing, teamTitle: 'Orders', team: TEAM_LINK }
    const state = { uid: 'ben', signIn: 'ben', busy: false, trouble: null, retryable: false, retry: vi.fn(), change: vi.fn() }
    const publish = (access: import('../io/linkAccess.ts').LinkAccess | null, denied = false) =>
      renderToStaticMarkup(<PublishSheet sheet={sheet} actions={actions} access={{ ...state, access, denied }} />)
    expect(publish({ part: 'owner', owned: { readers: [], publishers: [], changes: [], audience: 'workspace' } })).toContain('Everyone in your Workspace')
    expect(publish({ part: 'publisher', audience: 'named' })).toContain('named readers')
    expect(publish({ part: 'publisher' })).toContain('couldn’t check who can open')
    expect(publish({ part: 'reader', audience: 'named' })).toContain('You can no longer publish')
    expect(publish(null, true)).not.toContain('Orders')
    expect(publish(null, true)).not.toContain('What changed')
    expect(publish(null, true)).toContain('Share a copy')
    const typed = renderToStaticMarkup(<PublishSheet sheet={{ ...sheet, team: { ...TEAM_LINK, note: 'My note' } }} actions={actions} access={{ ...state, access: null, denied: true }} />)
    expect(typed).toMatch(/id="share-note"[^>]*readOnly=""[^>]*value="My note"/)
  })

  it('asks what changed, in a line, and holds the note to 140 letters', () => {
    const html = inTeamMode({ team: TEAM_LINK })

    expect(html).toContain('What changed, in a line')
    expect(html).toContain('id="share-note"')
    expect(html).toMatch(/maxlength="140"/i)
    expect(html).toContain('placeholder="e.g. Payments now writes to the outbox."')
    expect(inTeamMode()).not.toContain('id="share-note"')
  })

  it('repeats how long a link lasts, and that publishing restarts it', () => {
    expect(words(inTeamMode({ team: TEAM_LINK }))).toContain('Publishing renews the current lifetime.')
    expect(words(inTeamMode({ team: TEAM_LINK }, 30))).toContain('Publishing renews this link for 30 days.')
    expect(words(inTeamMode({ team: TEAM_LINK }, 365))).toContain('Publishing renews this link for 365 days.')
    // The first make says what it always said, in the choice that makes it.
    expect(words(draw({ canTeam: true, teamReady: true, mode: 'team' }))).toContain('Team links last 90 days by default. Your team is the Workspace you signed in to.')
  })

  it('shows what watchers will be told, one change to a line, once it is worked out', () => {
    const told = inTeamMode({ team: { ...TEAM_LINK, summary: '+ queue (queue)\n1 settled · 0 new' } })

    expect(told).toContain('<li>+ queue (queue)</li>')
    expect(told).toContain('<li>1 settled · 0 new</li>')
    expect(words(told)).toContain('Watchers will be told:')
    expect(words(told)).not.toContain('What your team will be told')
    // Nothing is promised where nothing has been worked out yet.
    expect(inTeamMode({ team: TEAM_LINK })).not.toContain('share__summary')
  })

  it('says when another publish got there first, and offers to reload the latest', () => {
    const beaten = inTeamMode({ team: { ...TEAM_LINK, conflict: true } })

    expect(words(beaten)).toContain('Someone published a newer version just now.')
    expect(beaten).toMatch(/<button[^>]*>Reload the latest</)
    expect(inTeamMode({ team: TEAM_LINK })).not.toContain('Someone published a newer version')
  })

  it('holds the publish while it is on its way, and shows the link of its own where no sealed link stands', () => {
    expect(offered(inTeamMode({ team: TEAM_LINK }))).toContainEqual(['Publish update', false])
    expect(inTeamMode({ team: { ...TEAM_LINK, publishing: true } })).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Publishing…/)
    expect(renderToStaticMarkup(<ShareSheet sheet={{ ...standing, canTeam: true, teamReady: true, mode: 'team', team: TEAM_LINK, madeTeamHere: true }} actions={actions} />)).toContain(
      `value="${TEAM_URL}"`,
    )
    expect(renderToStaticMarkup(<ShareSheet sheet={{ ...standing, canTeam: true, teamReady: true, mode: 'team', team: TEAM_LINK, madeTeamHere: true }} actions={actions} />)).toContain(
      'Copy link',
    )
  })
})

describe('the members the sheet names before the link is made', () => {
  const asAccount = (who: ReturnType<AuthApi['current']>): AuthApi => ({ ...signedOutAuth(), available: true, current: () => who })
  const workspace = { uid: 'one', email: 'ana@example.com', hd: 'example.com' }
  const personal = { uid: 'one', email: 'ana@example.com', hd: null, personalGoogle: true as const }
  const named = { canTeam: true, teamReady: true, mode: 'team' as const, teamAudience: 'named' as const }
  const namedWith = (readerEmails: string, more: Partial<Sheet> = {}) => draw({ ...named, readerEmails, ...more })

  afterEach(() => {
    firebaseAuthIs(signedOutAuth())
  })

  it('refuses the owner\u2019s own address, as the readers form will after the link is made', () => {
    firebaseAuthIs(asAccount(workspace))
    const html = namedWith('ana@example.com, ben@example.com')
    expect(html).toContain('Check these addresses · ana@example.com')
    expect(html).not.toContain('ready to confirm')
  })

  it('refuses an address outside the Workspace, so a mixed list never looks ready', () => {
    firebaseAuthIs(asAccount(workspace))
    const html = namedWith('ben@example.com, zoe@other.example')
    expect(html).toContain('Check these addresses · zoe@other.example')
    expect(html).not.toContain('ready to confirm')
  })

  it('counts a ready Workspace address once, repeated or not', () => {
    firebaseAuthIs(asAccount(workspace))
    expect(namedWith('ben@example.com')).toContain('1 address ready to confirm after you make the link')
    expect(namedWith('ben@example.com, ben@example.com')).toContain('1 address ready to confirm after you make the link · 1 repeated')
    // A list that can be confirmed whole leaves the link open to make.
    expect(offered(namedWith('ben@example.com'))).toContainEqual(['Make the link', false])
  })

  it('leaves the link open to make while the optional list names nobody', () => {
    expect(offered(draw({ ...named }))).toContainEqual(['Make the link', false])
    expect(offered(namedWith('   '))).toContainEqual(['Make the link', false])
  })

  it('holds the link back while the list holds a refused entry, and points the button at the reason', () => {
    firebaseAuthIs(asAccount(workspace))
    const own = namedWith('ana@example.com')
    expect(offered(own)).toContainEqual(['Make the link', true])
    expect(own).toMatch(/aria-describedby="share-members-note"/)
    expect(offered(namedWith('zoe@other.example'))).toContainEqual(['Make the link', true])
    expect(offered(namedWith('ben@example.com, not-an-email'))).toContainEqual(['Make the link', true])
  })

  it('holds the link back while the list takes more than a link holds, and says so', () => {
    const many = Array.from({ length: READER_LIMIT + 1 }, (_, n) => `reader${n}@acme.example`).join(' ')
    const html = namedWith(many)
    expect(offered(html)).toContainEqual(['Make the link', true])
    expect(html).toContain(`A link can have up to ${READER_LIMIT} readers. Remove some addresses.`)
  })

  it('leaves the anonymous link to its own readiness, whatever the named list holds', () => {
    const anonymous = draw({ canTeam: true, teamReady: true, mode: 'link', teamAudience: 'named', readerEmails: 'not-an-email' })
    expect(offered(anonymous)).toContainEqual(['Make a link', false])
  })

  it('takes any verified address on a personal link, and still refuses the owner\u2019s own', () => {
    firebaseAuthIs(asAccount(personal))
    const other = namedWith('ben@other.example', { personalTeam: true })
    expect(other).toContain('1 address ready to confirm after you make the link')
    expect(other).not.toContain('Check these addresses')
    const own = namedWith('ana@example.com', { personalTeam: true })
    expect(own).toContain('Check these addresses · ana@example.com')
    expect(own).not.toContain('ready to confirm')
  })
})

describe('keeping public and team links apart', () => {
  const publicLink = { url: LINK, until: UNTIL, changed: true }

  // Publish is the team link's alone; Share shows each link where it belongs, and one Copy link acts.
  it('says nothing of a public link in Publish, and shows each link in Share with one Copy', () => {
    const publish = inTeamMode({ link: publicLink })
    expect(publish).not.toContain(`value="${LINK.replace(/&/g, '&amp;')}"`)

    const share = draw({ link: publicLink, team: TEAM_LINK })
    expect(share).toContain(`value="${TEAM_URL}"`)
    expect(share).toContain(`value="${LINK.replace(/&/g, '&amp;')}"`)
    expect(share.match(/Copy link/g)?.length).toBe(1)
    // The anonymous link is the one Share manages: brought up to date, stopped.
    expect(says(share)).toContain('Update link')
    expect(says(share)).toContain('Stop sharing')
  })

  it('says teammates and watchers lose a stopped team link, where the stop asks first', () => {
    // The stop of a team link stands in the settings of the link, and asks before it acts.
    const [settings] = Object.values(import.meta.glob<string>('./LinkSettings.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(settings).toContain('Stop this team link? Teammates and watchers will no longer be able to open it.')
  })

  it('picks the active URL for Copy link and keeps the public link when a team link is made', () => {
    expect(activeUrlOf({ mode: 'team', link: { url: LINK, until: UNTIL, changed: false }, team: TEAM_LINK })).toBe(TEAM_URL)
    expect(activeUrlOf({ mode: 'link', link: { url: LINK, until: UNTIL, changed: false }, team: TEAM_LINK })).toBe(LINK)
  })

  it('selects the copy URL across both modes and falls back to the team link on a team-only sheet', () => {
    const publicOnly = { url: LINK, until: UNTIL, changed: false }
    expect(shareCopyUrl({ mode: 'team', link: publicOnly, team: TEAM_LINK })).toBe(TEAM_URL)
    expect(shareCopyUrl({ mode: 'link', link: publicOnly, team: TEAM_LINK })).toBe(LINK)
    expect(shareCopyUrl({ mode: 'link', link: null, team: TEAM_LINK })).toBe(TEAM_URL)
    expect(shareCopyUrl({ mode: 'team', link: null, team: TEAM_LINK })).toBe(TEAM_URL)
    expect(shareCopyUrl({ mode: 'team', link: publicOnly, team: undefined })).toBeNull()
    expect(shareCopyUrl({ mode: 'link', link: null, team: undefined })).toBeNull()
    expect(pendingReaderDraft({ madeTeamHere: true, teamAudience: 'named', readerEmails: 'ben@acme.example' })).toBe('ben@acme.example')
    expect(pendingReaderDraft({ madeTeamHere: true, teamAudience: 'workspace', readerEmails: 'ben@acme.example' })).toBeUndefined()
    expect(pendingReaderDraft({ madeTeamHere: false, teamAudience: 'named', readerEmails: 'ben@acme.example' })).toBeUndefined()
  })
})

const COPY_ID = 'bbcdefghijklmnop'
const COPY_URL = 'https://sruja-ai.github.io/#s=bbcdefghijklmnop'
/** The link a copy of someone else's was opened from, as the sheet holds it. */
const COPY_LINK = { share: COPY_ID, url: COPY_URL, watching: false, trouble: null }

describe('sharing a copy from Publish', () => {
  it('leaves the team link behind, so the choice asks again and a copy can be made', () => {
    const dialog = Object.values(import.meta.glob<string>('./Share{Dialog,Form}.tsx', { eager: true, query: '?raw', import: 'default' })).join('\n')

    // The sheet that asks who a link is for cannot ask while the owner's link stands on it.
    expect(dialog).toMatch(/shareCopy: \(\) => \{[\s\S]{0,200}team: undefined, madeTeamHere: undefined/)
  })
})

describe('the watch under the link of a copy', () => {
  it('says where the copy came from, and offers the watch under it', () => {
    const html = draw({ copy: COPY_LINK })

    expect(html).toContain('The link this copy came from')
    expect(html).toContain(`value="${COPY_URL}"`)
    expect(html).toMatch(/aria-pressed="false"/)
    expect(words(html)).toContain('Watch')
  })

  it('asks about the directory for a copy too, since its owner may have opened it in another browser', () => {
    expect(draw({ copy: COPY_LINK })).toContain(`data-listing-of="${COPY_ID}"`)
    expect(draw()).not.toContain('data-listing-of')
  })

  it('reads Watching while the watch is on', () => {
    const on = draw({ copy: { ...COPY_LINK, watching: true } })

    expect(on).toMatch(/aria-pressed="true"/)
    expect(words(on)).toContain('Watching')
  })

  it('says what became of the watch where the service said no', () => {
    const said = draw({ copy: { ...COPY_LINK, trouble: 'The share service did not answer. Try the link again in a moment.' } })

    expect(said).toMatch(/role="status"[^>]*>The share service did not answer/)
  })

  it('belongs to a copy only: not where the link is this person\u2019s own, and not where this diagram came from none', () => {
    expect(words(draw({ team: TEAM_LINK }))).not.toContain('Watch')
    expect(words(draw())).not.toContain('Watch')
  })

  // That happens in a page, which a server that draws one once has none of, so the wiring is read from the source.
  it('asks the service before changing the watch label', () => {
    const dialog = Object.values(import.meta.glob<string>('./Share{Dialog,Form}.tsx', { eager: true, query: '?raw', import: 'default' })).join('\n')

    expect(dialog).toMatch(/next \? await watchTeam\(copy\.share, token\) : await unwatchTeam\(copy\.share, token\)/)
    expect(dialog).toMatch(/listWatching\(token\)/)
  })
})

const HOOK = { n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }
const HOOKS = { list: [HOOK], adding: false, url: '', trouble: null }

describe('the channels the owner tells', () => {
  /** The channels block as the settings draw it, with the presses told to stand-ins. */
  const block = (hooks: TeamHooks) => {
    const heard: string[] = []
    const html = renderToStaticMarkup(
      <HooksBlock
        hooks={hooks}
        onUrl={(url) => heard.push(`url:${url}`)}
        onAdd={() => heard.push('add')}
        onTest={(n) => heard.push(`test:${n}`)}
        onRemove={(n) => heard.push(`remove:${n}`)}
      />,
    )
    return { html, heard }
  }

  it('stands under the owner\u2019s own link only: the settings draw it where this browser publishes, and Publish does not', () => {
    // The block is behind the owner's gate in the settings, read from the source.
    const [settings] = Object.values(import.meta.glob<string>('./LinkSettings.tsx', { eager: true, query: '?raw', import: 'default' }))
    expect(settings).toMatch(/\{owner && \([\s\S]*?HooksBlock/)
    // Publish carries no channels: they are the settings'.
    expect(words(inTeamMode({ team: TEAM_LINK, hooks: HOOKS }))).not.toContain('Tell a channel')
  })

  it('renders each channel as its host and last four, with a test and a remove, and never the url', () => {
    const { html } = block(HOOKS)

    expect(words(html)).toContain('hooks.slack.com ····wxyz')
    expect(words(html)).toContain('Send a test')
    expect(words(html)).toContain('Remove')
    // A webhook url is a secret: the service keeps it, the sheet never shows it.
    expect(html).not.toContain('services/T0000')
  })

  it('says of a switched-off channel why it is off and what brings it back', () => {
    const off = block({ ...HOOKS, list: [{ ...HOOK, disabled: true }] })

    expect(words(off.html)).toContain('Turned off after three missed updates. Remove and add a working URL again to turn it back on.')
    expect(words(block(HOOKS).html)).not.toContain('Turned off')
  })

  it('says where an ask of the channels came to nothing', () => {
    const said = block({ ...HOOKS, trouble: 'A link can have at most three channels.' })

    expect(said.html).toMatch(/role="status"[^>]*>A link can have at most three channels\./)
  })

  it('holds the add of a channel while it is on its way, and takes what is pasted', () => {
    expect(block({ ...HOOKS, adding: true }).html).toMatch(/<button[^>]*disabled=""[^>]*>Adding…</)
    expect(block(HOOKS).html).toMatch(/<button[^>]*>Add</)
    expect(block({ ...HOOKS, url: 'https://hooks.example/x' }).html).toContain('value="https://hooks.example/x"')
  })

  // The presses ask the service through the channel flow, under the settings' own id. That happens in a page,
  // which a server that draws one once has none of, so the wiring is read from the source, the way the watch's is.
  it('wires the presses to the asks of the service', () => {
    const [settings] = Object.values(import.meta.glob<string>('./LinkSettings.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(settings).toMatch(/askHooks\(\(say\) => addChannel\(\{ id: row\.id, hooks \}, say\)\)/)
    expect(settings).toMatch(/askHooks\(\(say\) => removeChannel\(\{ id: row\.id, n, hooks \}, say\)\)/)
    expect(settings).toMatch(/askHooks\(\(say\) => testChannel\(\{ id: row\.id, n, hooks \}, say\)\)/)
    expect(settings).toMatch(/askHooks\(\(say\) => loadTeamHooks\(row\.id, say\)\)/)
    // The Share sheet's own asks are where they were.
    const dialog = Object.values(import.meta.glob<string>('./Share{Dialog,Form}.tsx', { eager: true, query: '?raw', import: 'default' })).join('\n')
    expect(dialog).toMatch(/loadTeamHooks\(home\.share, \(hooks\) => \{/)
    // The newest ask is the one whose answer lands: an answer to an ask another ask has got past
    // says nothing, so a slow load cannot set down a list older than a mutation just applied.
    expect(settings).toMatch(/const at = \+\+asks\.current/)
    expect(settings).toMatch(/if \(at !== asks\.current \|\| signIn !== ownerOf\(firebaseAuth\(\)\.current\(\)\)\) return/)
    // The field is cleared only while it still holds what the ask sent: typing that landed while the
    // ask was out is kept.
    expect(settings).toMatch(/said\.url === '' && current\.url !== '' \? current\.url : said\.url/)
  })
})

describe('the publish flow', () => {
  /** The drawing as it went out with the last publish: a service and its store. */
  const baseDrawing = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')])

  /** The drawing as it stands now: a queue came between them. */
  const queuedDrawing = () =>
    model([node('svc1', 'service'), node('db1', 'database'), node('queue1', 'queue')], [edge('svc1', 'db1', {}, 'e1'), edge('svc1', 'queue1', {}, 'e2')])

  /** What a link holds for a drawing on its own: the model alone. With drawings beneath it, it is a bundle of them. */
  const asSent = (drawing: ReturnType<typeof baseDrawing>) => JSON.stringify(drawing)
  const asBundle = (drawing: ReturnType<typeof baseDrawing>) => JSON.stringify({ diagrams: [{ id: 'd1', name: 'Orders', model: drawing }] })

  function fakeStorage(): StorageLike {
    const entries = new Map<string, string>()
    return {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
  }

  const asInApp = (over: Partial<AuthApi> = {}): AuthApi => ({
    available: true,
    signInWithGithub: async () => null,
    async signInWithGoogle() {
      return null
    },
    async signOut() {},
    current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
    async idToken() {
      return 'a-token'
    },
    whenChanged: () => () => {},
    ...over,
  })

  let storage: StorageLike
  const said: { team: Sheet['team']; trouble: string | null }[] = []
  const hear = (team: Sheet['team'], trouble?: string | null) => said.push({ team, trouble: trouble ?? null })
  const last = () => said.at(-1)

  /** The drawing open, changed since the last publish, and the id of it. The link record is kept in the storage of the test's own, as the flow is handed it. */
  const openOrders = async (withRecord = true) => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
    await useDiagrams.getState().importModel(baseDrawing(), 'Orders')
    if (withRecord) {
      // A publish of the drawing alone is kept as the model alone, exactly as the link carries it.
      setTeamLinkRecord(TEAM_ID, { version: 1, note: '', summary: '', diagramJson: asBundle(baseDrawing()), publishedAt: '2026-12-15T09:00:00.000Z', title: 'Orders', days: 90 }, storage)
    }
    await useDiagram.getState().replace(queuedDrawing())
    return useDiagrams.getState().id
  }

  /** Waits until something has happened, or gives up saying so. */
  const until = async (is: () => boolean) => {
    for (let at = 0; at < 200 && !is(); at += 1) await new Promise((resolve) => setTimeout(resolve, 5))
  }

  beforeEach(() => {
    storage = fakeStorage()
    // The store's own writes land in the same storage the flow is handed: a keeper that refuses a
    // write holds an open back whole, so the tests keep a keeper that answers.
    vi.stubGlobal('localStorage', storage)
    useDiagramStorage(storage)
    said.length = 0
    shareServiceIs('https://share.example')
    firebaseAuthIs(asInApp())
  })

  afterEach(() => {
    firebaseAuthIs(signedOutAuth())
    shareServiceIs(null)
    shareFetchIs(fetch)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
  })

  it('works out what the team will be told, and shows it before the send goes out', async () => {
    const diagramId = await openOrders()
    const sent: { body?: Record<string, unknown>; ifMatch?: string | null } = {}
    let letSendThrough = () => {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        sent.ifMatch = new Headers(init.headers).get('If-Match')
        return new Promise<Response>((through) => {
          letSendThrough = () => through(new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 }))
        })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    const publishing = publishTeamUpdate(
      { id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Add a queue before the store', team: { ...TEAM_LINK } },
      hear,
      storage,
    )

    await until(() => sent.body !== undefined)
    const onTheSheet = last()?.team
    // The preview stands on the sheet while the send is still on the line.
    expect(onTheSheet?.summary).toContain('+ queue1 (queue)')
    expect(onTheSheet?.publishing).toBe(true)
    // What goes out is what was shown, and it stands on the version this browser sent last.
    expect(sent.body?.summary).toBe(onTheSheet?.summary)
    expect(sent.body?.note).toBe('Add a queue before the store')
    expect(sent.ifMatch).toBe('1')

    letSendThrough()
    await publishing

    expect(last()?.team?.publishing).toBe(false)
    expect(last()?.team?.version).toBe(2)
    expect(last()?.trouble).toBeNull()
  })

  it('counts inner and live comments in both sharing warnings without saving the preview', async () => {
    const parent = await openOrders(false)
    await useDiagrams.getState().zoomIn('svc1')
    const db = useDiagram.getState().addBlock('database', { x: 20, y: 20 })
    useDiagram.getState().addComment(db, 'Ada', 'Keep a replica?')
    await useDiagrams.getState().up()
    expect(useDiagrams.getState().id).toBe(parent)

    const write = vi.spyOn(storage, 'setItem')
    const checkBoth = (expected: string) => {
      for (const html of [draw(), inTeamMode({ team: TEAM_LINK })]) {
        expect(words(html)).toContain(expected)
        expect(words(html)).toContain('A comment carries the name of whoever wrote it.')
      }
      expect(write).not.toHaveBeenCalled()
    }
    checkBoth('1 comment goes with the link.')
    useDiagram.getState().addComment('svc1', 'Ben', 'Who owns this service?')
    checkBoth('2 comments go with the link.')
  })

  it('tells the team of a change inside a drawing beneath, named for itself', async () => {
    // The link carries a system: the overview and the drawing beneath it, published as they stand.
    // Since the publish, only the drawing beneath changed — and the note says so, under its name.
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
    await useDiagrams.getState().openBundle(
      [
        { id: 'd1', name: 'Orders', systemId: 's1', parent: null, model: model([{ ...node('svc1', 'service'), opens: 'd2' }]) },
        { id: 'd2', name: 'Payment API, inside', systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: model([node('db1', 'database')]) },
      ],
      { systems: [{ id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-15T09:00:00.000Z', updatedAt: '2026-12-15T09:00:00.000Z' }] },
    )
    const mainId = useDiagrams.getState().id
    const child = useDiagrams.getState().listing.find((one) => one.id !== mainId)!
    setTeamLinkRecord(TEAM_ID, { version: 1, note: '', summary: '', diagramJson: useDiagrams.getState().toTeamJson(), publishedAt: '2026-12-15T09:00:00.000Z', title: 'Orders', days: 90 }, storage)

    // The queue came in the drawing beneath, not in the overview.
    await useDiagrams.getState().openFrom('svc1')
    useDiagram.getState().addBlock('queue', { x: 400, y: 100 })
    await useDiagrams.getState().up()
    expect(useDiagrams.getState().id).toBe(mainId)

    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId: mainId, title: 'Orders', days: 90, note: 'The API took a queue', team: { ...TEAM_LINK } }, hear, storage)

    // The overview is as it went out and says nothing; the drawing beneath is named, and its queue with it.
    expect(sent.body?.summary).toContain(`"${child.name}": + Queue 1 (queue)`)
    expect(sent.body?.summary).not.toContain('+ Orders')
  })

  it('tells the team of a change to a block of a drawing beneath, where only its words moved', async () => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
    await useDiagrams.getState().openBundle(
      [
        { id: 'd1', name: 'Orders', systemId: 's1', parent: null, model: model([{ ...node('svc1', 'service'), opens: 'd2' }]) },
        { id: 'd2', name: 'Payment API, inside', systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: model([node('db1', 'database')]) },
      ],
      { systems: [{ id: 's1', name: 'Orders system', rootDiagramId: 'd1', createdAt: '2026-12-15T09:00:00.000Z', updatedAt: '2026-12-15T09:00:00.000Z' }] },
    )
    const mainId = useDiagrams.getState().id
    const child = useDiagrams.getState().listing.find((one) => one.id !== mainId)!
    setTeamLinkRecord(TEAM_ID, { version: 1, note: '', summary: '', diagramJson: useDiagrams.getState().toTeamJson(), publishedAt: '2026-12-15T09:00:00.000Z', title: 'Orders', days: 90 }, storage)

    // A note came on the store of the drawing beneath: nothing came, went or was renamed.
    await useDiagrams.getState().openFrom('svc1')
    const blockId = useDiagram.getState().model.nodes[0]!.id
    const blockName = useDiagram.getState().model.nodes[0]!.name
    useDiagram.getState().updateBlock(blockId, { notes: 'Holds the balances.' })
    await useDiagrams.getState().up()

    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId: mainId, title: 'Orders', days: 90, note: 'The store keeps its words', team: { ...TEAM_LINK } }, hear, storage)

    expect(sent.body?.summary).toContain(`"${child.name}": ${blockName}: notes`)
    expect(sent.body?.summary).not.toBe('')
  })

  it('says the drawing changed where the change is beyond the blocks and connections', async () => {
    const diagramId = await openOrders()
    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    // The drawing was checked: nothing moved on it that the blocks and connections can say.
    const checked = { ...baseDrawing(), checked: { by: 'Ana', at: '2026-12-17T11:00:00.000Z' } }
    useDiagram.setState({ model: checked })

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Marked checked', team: { ...TEAM_LINK } }, hear, storage)

    // The note is never empty over what went out: the drawing is named as changed beyond the words
    // the blocks and connections carry.
    expect(sent.body?.summary).toBe('changed beyond the blocks and connections')
  })

  it('remembers the version and the note it sent, so the next publish stands on them', async () => {
    const diagramId = await openOrders()
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Add a queue before the store', team: { ...TEAM_LINK } }, hear, storage)

    const record = teamLinkRecordOf(TEAM_ID, storage)
    expect(record).toMatchObject({ version: 2, note: 'Add a queue before the store' })
    // The drawing as it was sent is kept, not the one on the canvas now.
    expect(record?.diagramJson).toContain('queue1')
    // And the diagram remembers which team link is its own.
    expect(originOf(diagramId, storage)).toEqual({ share: TEAM_ID, version: 2 })
    // The line under the name reads the link at the version that just went out.
    expect(useTeamHead.getState().head?.version).toBe(2)
    // Evidence is left out unless it is asked for, and the record says which it was.
    expect(record?.includesEvidence).toBe(false)
    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: '', team: { ...TEAM_LINK, version: 2 }, includeEvidence: true }, hear, storage)
    expect(teamLinkRecordOf(TEAM_ID, storage)?.includesEvidence).toBe(true)
  })

  it('sends the title and lifetime the record carries, restored where the sheet opens again', async () => {
    const diagramId = await openOrders(false)
    // A publish before this one carried a title of its own and a longer life: the sheet opens with them in its
    // fields, and the next publish sends them, not a blank title and the default days.
    setTeamLinkRecord(TEAM_ID, { version: 1, note: '', summary: '', diagramJson: asBundle(baseDrawing()), publishedAt: '2026-12-15T09:00:00.000Z', title: 'Payments platform', days: 365 }, storage)
    const restored = restoredTeamState(teamLinkRecordOf(TEAM_ID, storage))
    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: restored.title, days: restored.days, note: 'Add a queue before the store', team: { ...TEAM_LINK } }, hear, storage)

    expect(sent.body?.title).toBe('Payments platform')
    expect(sent.body?.days).toBe(365)
    // And what is remembered of the publish keeps them, for the sheet after this one.
    expect(teamLinkRecordOf(TEAM_ID, storage)).toMatchObject({ title: 'Payments platform', days: 365 })
  })

  it('names what went in the words of the base, where the later drawing lost the blocks', async () => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
    const base = model([{ ...node('old1', 'service'), name: 'Old service' }, { ...node('db1', 'database'), name: 'Orders DB' }], [edge('old1', 'db1', {}, 'e1')])
    await useDiagrams.getState().importModel(base, 'Orders')
    setTeamLinkRecord(TEAM_ID, { version: 1, note: '', summary: '', diagramJson: asBundle(base), publishedAt: '2026-12-15T09:00:00.000Z', title: 'Orders', days: 90 }, storage)
    // The block and its connection went since the base; only the later drawing knows the ids it dropped.
    await useDiagram.getState().replace(model([], []))
    // The app's own way of emptying writes the save as it goes (the structural deletes do), so the
    // kept save carries the emptied drawing: settled() holds an empty canvas back where the diagram
    // was never put on screen, and this one was.
    useDiagrams.getState().updateStoredModel(useDiagrams.getState().id, model([], []))
    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId: useDiagrams.getState().id, title: 'Orders', days: 90, note: 'The old path went', team: { ...TEAM_LINK } }, hear, storage)

    expect(sent.body?.summary).toContain('− Old service → Orders DB')
    // No raw id stands where a name the base knew would do.
    expect(sent.body?.summary).not.toContain('old1')
  })

  // The sheet's own opening is done in a page, which a server that draws one once has none of: that the fields
  // take the record's title and lifetime, and that a publish gone out clears old trouble, is read from the source.
  it('restores the fields from the record on open, and clears old trouble once the publish is out', () => {
    const dialog = Object.values(import.meta.glob<string>('./Share{Dialog,Form}.tsx', { eager: true, query: '?raw', import: 'default' })).join('\n')

    expect(dialog).toMatch(/restoredTeamState\(own\)/)
    // The lifetime is the service's to say: the record's publish time is not one, and the reopened
    // settings keep quiet until the service answers.
    expect(dialog).toMatch(/idleTeamPublish\(.*, '', home\.version\)/)
    expect(dialog).toMatch(/sheet=\{\{ \.\.\.sheet, mode, teamTitle, teamDays,/)
    // What a publish that went out says, and what it keeps, is the flow's to say.
    const [flows] = Object.values(import.meta.glob<string>('./shareFlows.ts', { eager: true, query: '?raw', import: 'default' }))
    expect(flows).toMatch(/note: what\.note, summary \}, null\)/)
  })

  it('the reload leaves the record the publisher\u2019s own, so the desk it belongs to keeps it', async () => {
    await openOrders()
    shareFetchIs((async (url: string | URL | Request) => {
      if (String(url).endsWith(`/s/${TEAM_ID}`)) {
        return new Response(JSON.stringify({ id: TEAM_ID, diagram: JSON.parse(asBundle(baseDrawing())), expiresAt: UNTIL, title: 'Orders', version: 3, publishedAt: '2026-12-15T09:32:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)
    const who = { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
    setTeamLinkRecord(TEAM_ID, { version: 2, note: '', summary: '', diagramJson: asBundle(baseDrawing()), publishedAt: '2026-12-15T09:30:00.000Z', title: 'Orders', days: 90, publisherUid: who.uid }, storage)

    await reloadLatestTeam({ id: TEAM_ID, team: { ...TEAM_LINK, version: 2 } }, hear, storage)

    expect(ownedRecordOf(TEAM_ID, storage)?.publisherUid).toBe('user-1')
  })

  it('says when another publish got there first, and keeps what was known for the reload', async () => {
    const diagramId = await openOrders()
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        return new Response(JSON.stringify({ error: 'version' }), { status: 409 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Add a queue before the store', team: { ...TEAM_LINK } }, hear, storage)

    const beaten = last()?.team
    expect(beaten?.conflict).toBe(true)
    expect(beaten?.publishing).toBe(false)
    // What this browser sent last stays as the record: the reload brings the newer one in.
    expect(teamLinkRecordOf(TEAM_ID, storage)?.version).toBe(1)
    const html = renderToStaticMarkup(<PublishSheet sheet={{ ...standing, canTeam: true, teamReady: true, team: beaten ?? undefined }} actions={actions} />)
    expect(html).toContain('Someone published a newer version just now.')
    expect(html).toMatch(/<button[^>]*>Reload the latest</)
  })

  it('brings the latest back, and clears the conflict', async () => {
    await openOrders()
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).endsWith(`/s/${TEAM_ID}?view=portfolio`)) {
        const headers = new Headers(init.headers)
        expect(headers.get('Authorization')).toContain('a-token')
        return new Response(JSON.stringify({ diagram: JSON.parse(asSent(queuedDrawing())), expiresAt: UNTIL, title: 'Orders', version: 2 }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await reloadLatestTeam({ id: TEAM_ID, team: { ...TEAM_LINK, conflict: true } }, hear, storage)

    const latest = last()?.team
    expect(latest?.conflict).toBe(false)
    expect(latest?.version).toBe(2)
    // The record stands on the version that is now the latest, so the next publish is said as a change from it.
    const record = teamLinkRecordOf(TEAM_ID, storage)
    expect(record?.version).toBe(2)
    expect(record?.diagramJson).toContain('queue1')
  })

  it('opens the fetched latest beside this one, and says so', async () => {
    await openOrders()
    // What the reload asked the store to open: the latest version, beside the drawing still on the canvas.
    const opened: [string, number, string][] = []
    useDiagrams.setState({
      openTeamVersion: async (share: string, n: number, text: string) => {
        opened.push([share, n, text])
        return true
      },
    })
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).endsWith(`/s/${TEAM_ID}?view=portfolio`)) {
        return new Response(JSON.stringify({ diagram: JSON.parse(asSent(queuedDrawing())), expiresAt: UNTIL, title: 'Orders', version: 2 }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await reloadLatestTeam({ id: TEAM_ID, team: { ...TEAM_LINK, conflict: true } }, hear, storage)

    // The fetched latest is opened under its own name, so the canvas is no longer the version the link left behind.
    expect(opened).toEqual([[TEAM_ID, 2, asSent(queuedDrawing())]])
    expect(last()?.trouble).toBe('The latest opens beside this one; bring over what you want to keep.')
    expect(last()?.team?.conflict).toBe(false)
  })

  it('stands on the version it last saw even where its own record is gone, fetching that version as the base', async () => {
    const diagramId = await openOrders(false)
    const sent: { ifMatch?: string | null } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      const at = String(url)
      if (init?.method === 'GET' && at.endsWith(`/s/${TEAM_ID}/versions/1`)) {
        return new Response(
          JSON.stringify({ diagram: JSON.parse(asBundle(baseDrawing())), note: '', publishedAt: '2026-12-15T09:00:00.000Z', publishedBy: 'a@example.com', summary: '' }),
          { status: 200 },
        )
      }
      if (init?.method === 'PUT' && at.endsWith(`/s/${TEAM_ID}`)) {
        sent.ifMatch = new Headers(init.headers).get('If-Match')
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'The queue came', team: { ...TEAM_LINK } }, hear, storage)

    expect(sent.ifMatch).toBe('1')
    expect(last()?.team?.summary).toContain('+ queue1 (queue)')
    expect(teamLinkRecordOf(TEAM_ID, storage)?.version).toBe(2)
  })

  it('starts again from the sheet\u2019s version where the record is behind it', async () => {
    const diagramId = await openOrders()
    const sent: { ifMatch?: string | null; body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      const at = String(url)
      if (init?.method === 'GET' && at.endsWith(`/s/${TEAM_ID}/versions/2`)) {
        return new Response(
          JSON.stringify({ diagram: JSON.parse(asSent(queuedDrawing())), note: 'The queue came', publishedAt: '2026-12-15T09:20:00.000Z', publishedBy: 'other@example.com', summary: '+ queue1 (queue)' }),
          { status: 200 },
        )
      }
      if (init?.method === 'PUT' && at.endsWith(`/s/${TEAM_ID}`)) {
        sent.ifMatch = new Headers(init.headers).get('If-Match')
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 3, publishedAt: '2026-12-15T09:40:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    // The sheet heard of a version 2 from elsewhere; the record this browser kept stops at 1.
    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'The queue came', team: { ...TEAM_LINK, version: 2 } }, hear, storage)

    expect(sent.ifMatch).toBe('2')
    // Nothing has moved between the version it stands on and the canvas: nothing is said.
    expect(sent.body?.summary).toBe('')
    expect(teamLinkRecordOf(TEAM_ID, storage)?.version).toBe(3)
  })

  it('goes without where what it kept of the last publish cannot be read, saying so and sending nothing', async () => {
    await openOrders()
    // What a stray hand or an older release could have left: a record whose drawing is no drawing at all.
    storage.setItem(
      TEAM_LINKS_KEY,
      JSON.stringify({ [TEAM_ID]: { version: 1, note: '', summary: '', diagramJson: 'not json', publishedAt: '2026-12-15T09:00:00.000Z' } }),
    )
    const puts: number[] = []
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      const at = String(url)
      if (init?.method === 'PUT' && at.endsWith(`/s/${TEAM_ID}`)) {
        puts.push(1)
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId: TEAM_ID, title: 'Orders', days: 90, note: 'Add a queue', team: { ...TEAM_LINK } }, hear, storage)

    // Not left hanging busy, and told why nothing went out.
    expect(last()?.team?.publishing).toBe(false)
    expect(last()?.trouble).toContain('could not be read')
    expect(last()?.team?.conflict).toBe(false)
    // The link it knows a version of is never published blind.
    expect(puts).toEqual([])
    // And the record that could not be read is left as it was, for the reload to replace.
    expect(teamLinkRecordOf(TEAM_ID, storage)).toBeNull()
  })

  it('stands on the version it fetches where the record it kept is unreadable, and publishes cleanly on it', async () => {
    const diagramId = await openOrders()
    storage.setItem(
      TEAM_LINKS_KEY,
      JSON.stringify({ [TEAM_ID]: { version: 1, note: '', summary: '', diagramJson: 'not json', publishedAt: '2026-12-15T09:00:00.000Z' } }),
    )
    const sent: { ifMatch?: string | null } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      const at = String(url)
      if (init?.method === 'GET' && at.endsWith(`/s/${TEAM_ID}/versions/1`)) {
        return new Response(
          JSON.stringify({ diagram: JSON.parse(asSent(baseDrawing())), note: '', publishedAt: '2026-12-15T09:00:00.000Z', publishedBy: 'a@example.com', summary: '' }),
          { status: 200 },
        )
      }
      if (init?.method === 'PUT' && at.endsWith(`/s/${TEAM_ID}`)) {
        sent.ifMatch = new Headers(init.headers).get('If-Match')
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Add a queue', team: { ...TEAM_LINK } }, hear, storage)

    expect(last()?.team?.publishing).toBe(false)
    expect(last()?.trouble).toBeNull()
    expect(last()?.team?.version).toBe(2)
    expect(sent.ifMatch).toBe('1')
    expect(teamLinkRecordOf(TEAM_ID, storage)).toMatchObject({ version: 2, note: 'Add a queue' })
  })

  it('stands the publish down where the sign-in itself comes to nothing', async () => {
    const diagramId = await openOrders()
    firebaseAuthIs(
      asInApp({
        idToken: async () => {
          throw new Error('no line to the sign-in')
        },
      }),
    )
    const puts: number[] = []
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) puts.push(1)
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Add a queue', team: { ...TEAM_LINK } }, hear, storage)

    expect(last()?.team?.publishing).toBe(false)
    expect(last()?.trouble).toContain('could not be read')
    expect(puts).toEqual([])
  })

  it('publishes the landing of the first added block on the main diagram', async () => {
    const diagramId = await openOrders()
    const mainDiagramId = (JSON.parse(useDiagrams.getState().toTeamJson()) as { diagrams?: { id: string }[] }).diagrams?.[0]?.id ?? diagramId
    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Add queue', team: { ...TEAM_LINK } }, hear, storage)

    expect(sent.body?.landing).toEqual({ diagram: mainDiagramId, block: 'queue1' })
    expect(teamLinkRecordOf(TEAM_ID, storage)?.landing).toEqual({ diagram: mainDiagramId, block: 'queue1' })
  })

  it('publishes no landing when nothing structural changed', async () => {
    const diagramId = await openOrders()
    // Put the exact queued drawing back into the stored record, and move only a position on canvas.
    setTeamLinkRecord(TEAM_ID, { version: 1, note: '', summary: '', diagramJson: asBundle(queuedDrawing()), publishedAt: '2026-12-15T09:00:00.000Z', title: 'Orders', days: 90 }, storage)
    await useDiagram.getState().replace({ ...queuedDrawing(), layout: { svc1: { x: 400, y: 200, w: 180, h: 64 } } })
    const sent: { body?: Record<string, unknown> } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
        return new Response(JSON.stringify({ id: TEAM_ID, expiresAt: UNTIL, version: 2, publishedAt: '2026-12-15T09:31:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await publishTeamUpdate({ id: TEAM_ID, diagramId, title: 'Orders', days: 90, note: 'Tidied layout', team: { ...TEAM_LINK } }, hear, storage)

    expect(sent.body).not.toHaveProperty('landing')
    expect(teamLinkRecordOf(TEAM_ID, storage)).not.toHaveProperty('landing')
  })
})

/**
 * The channel flow behind the owner's presses: the same way a page runs it, the service reached through a line of
 * the test's own, and the block told each step as it happens, the way the form tells it.
 */
describe('the channel flow', () => {
  const FIELD_URL = 'https://hooks.slack.com/services/T0000/B0000/wxyz'
  const EMPTY: TeamHooks = { list: [], adding: false, url: '', trouble: null }
  const said: TeamHooks[] = []
  const hear = (hooks: TeamHooks) => said.push(hooks)
  const last = () => said.at(-1)

  const asHooked = (over: Partial<AuthApi> = {}): AuthApi => ({
    available: true,
    signInWithGithub: async () => null,
    async signInWithGoogle() {
      return null
    },
    async signOut() {},
    current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
    async idToken() {
      return 'a-token'
    },
    whenChanged: () => () => {},
    ...over,
  })

  beforeEach(() => {
    said.length = 0
    shareServiceIs('https://share.example')
    firebaseAuthIs(asHooked())
  })

  afterEach(() => {
    firebaseAuthIs(signedOutAuth())
    shareServiceIs(null)
    shareFetchIs(fetch)
  })

  it('asks the service to keep the webhook url in the field, and clears the field where it is kept', async () => {
    const sent: { url?: unknown; auth?: string | null } = {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}/hooks`)) {
        sent.url = (JSON.parse(String(init.body)) as { url?: unknown }).url
        sent.auth = new Headers(init.headers).get('Authorization')
        return new Response(JSON.stringify({ n: 3, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }), { status: 201 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await addChannel({ id: TEAM_ID, hooks: { ...EMPTY, url: FIELD_URL } }, hear)

    expect(sent.url).toBe(FIELD_URL)
    expect(sent.auth).toBe('Bearer a-token')
    expect(last()?.adding).toBe(false)
    expect(last()?.url).toBe('')
    expect(last()?.list).toEqual([{ n: 3, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }])
    expect(last()?.trouble).toBeNull()
  })

  it('says where the address is not one the service may send to, and keeps it in the field', async () => {
    shareFetchIs((async () => new Response(JSON.stringify({ error: 'word' }), { status: 400 })) as unknown as typeof fetch)

    await addChannel({ id: TEAM_ID, hooks: { ...EMPTY, url: 'https://evil.example/webhook' } }, hear)

    expect(last()?.adding).toBe(false)
    expect(last()?.url).toBe('https://evil.example/webhook')
    expect(last()?.trouble).toBe('That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.')
  })

  it('says where a link already tells three channels', async () => {
    shareFetchIs((async () => new Response(JSON.stringify({ error: 'hooks' }), { status: 400 })) as unknown as typeof fetch)

    await addChannel({ id: TEAM_ID, hooks: { ...EMPTY, url: FIELD_URL } }, hear)

    expect(last()?.trouble).toBe('A link can have at most three channels.')
  })

  it('brings the channels of the link where the block shows, and says why it cannot without a sign-in', async () => {
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).endsWith(`/s/${TEAM_ID}/hooks`)) {
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer a-token')
        return new Response(
          JSON.stringify({
            hooks: [
              { n: 1, host: 'chat.googleapis.com', last4: 'Aaaa', failures: 0, disabled: false },
              { n: 2, host: 'hooks.slack.com', last4: 'wxyz', failures: 2, disabled: false },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

    await loadTeamHooks(TEAM_ID, hear)

    expect(last()?.list).toHaveLength(2)
    expect(last()?.trouble).toBeNull()

    said.length = 0
    firebaseAuthIs(asHooked({ idToken: async () => null }))
    await loadTeamHooks(TEAM_ID, hear)
    expect(said).toEqual([{ list: [], adding: false, url: '', trouble: 'Sign in with Google to make a team link.' }])
  })

  it('keeps what was pasted where the add has no sign-in to stand on, and says so', async () => {
    firebaseAuthIs(asHooked({ idToken: async () => null }))

    await addChannel({ id: TEAM_ID, hooks: { ...EMPTY, url: FIELD_URL } }, hear)

    expect(last()?.adding).toBe(false)
    expect(last()?.url).toBe(FIELD_URL)
    expect(last()?.trouble).toBe('Sign in with Google to make a team link.')
  })

  // The block comes up with the owner's link, wherever the link is restored or first made — before, and
  // independently of, whatever the fetch of the channels hears back. That happens in a page, which a server that
  // draws one once has none of, so the wiring is read from the source, the way the watch's is.
  it('sets the channel block beside the owner\u2019s link, so the field takes typing before the list lands', () => {
    const dialog = Object.values(import.meta.glob<string>('./Share{Dialog,Form}.tsx', { eager: true, query: '?raw', import: 'default' })).join('\n')

    expect(dialog).toMatch(/team: restored \?\? undefined,[\s\S]*?hooks: restored \? emptyHooks\(\) : undefined/)
    const [flows] = Object.values(import.meta.glob<string>('./shareFlows.ts', { eager: true, query: '?raw', import: 'default' }))
    expect(flows).toMatch(/team: own,[\s\S]*?hooks: emptyHooks\(\)/)
  })

  it('sends the test message to a channel, and says so where the channel would not take it', async () => {
    const posts: number[] = []
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST' && String(url).endsWith(`/s/${TEAM_ID}/hooks/2`)) {
        posts.push(1)
        return new Response(JSON.stringify({ sent: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'hook' }), { status: 502 })
    }) as unknown as typeof fetch)
    const hooks: TeamHooks = { list: [{ n: 2, host: 'chat.googleapis.com', last4: 'Aaaa', failures: 0, disabled: false }], adding: false, url: '', trouble: null }

    await testChannel({ id: TEAM_ID, n: 2, hooks }, hear)

    expect(posts).toHaveLength(1)
    expect(last()?.trouble).toBeNull()

    await testChannel({ id: TEAM_ID, n: 1, hooks }, hear)

    expect(last()?.trouble).toBe('The channel did not take the message. Check the webhook URL, or make a new one.')
  })

  it('takes a channel away, and brings the list back to what the service keeps now', async () => {
    const rest = { n: 2, host: 'chat.googleapis.com', last4: 'Aaaa', failures: 0, disabled: false }
    const gone: string[] = []
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      const at = String(url)
      if (init?.method === 'DELETE' && at.endsWith(`/s/${TEAM_ID}/hooks/1`)) {
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer a-token')
        gone.push(at)
        return new Response('null', { status: 200 })
      }
      if (init?.method === 'GET' && at.endsWith(`/s/${TEAM_ID}/hooks`)) {
        return new Response(JSON.stringify({ hooks: [rest] }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)
    const hooks: TeamHooks = { list: [{ n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }, rest], adding: false, url: FIELD_URL, trouble: null }

    await removeChannel({ id: TEAM_ID, n: 1, hooks }, hear)

    expect(gone).toHaveLength(1)
    expect(last()?.list).toEqual([rest])
    expect(last()?.trouble).toBeNull()
  })
})
