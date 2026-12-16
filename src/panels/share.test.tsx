import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import type { StorageLike } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { TEAM_LINKS_KEY, originOf, restoredTeamState, setOrigin, setTeamLinkRecord, teamLinkRecordOf } from '../state/teamLinks.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
// The sheet is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { ShareSheet } from './ShareSheet.tsx'
import { activeUrlOf, addChannel, hooksFlow, loadTeamHooks, madeTeamSheet, publishTeamUpdate, reloadLatestTeam, removeChannel, stopActiveShare, testChannel, withAuth } from './shareTeam.ts'
import type { HooksOutcome, TeamReport } from './shareTeam.ts'

/** A promise the test holds and resolves by hand, so answers can land in any order. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((run) => (resolve = run))
  return { promise, resolve }
}
import type { ShareSheet as Sheet, TeamHooks } from './share.ts'
import { worksUntil } from './share.ts'

/*
 * The sheet is drawn once, the way a server draws a page, in each state it can be in. What it says and what it offers
 * is read from the markup; what it does when pressed is asked of the store, and is tried out there.
 */

const actions = { make: () => undefined, makeTeam: () => undefined, setMode: () => undefined, setTeamTitle: () => undefined, setTeamDays: () => undefined, setTeamNote: () => undefined, publishTeam: () => undefined, reloadLatest: () => undefined, toggleCopyWatch: () => undefined, setHookUrl: () => undefined, addHook: () => undefined, removeHook: () => undefined, testHook: () => undefined, copy: () => undefined, askToStop: () => undefined, keep: () => undefined, stop: () => undefined, download: () => undefined, close: () => undefined }
const LINK = 'https://sruja-ai.github.io/#s=abcdefghijklmnop&k=kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk'
const UNTIL = '2027-12-12T09:30:00.000Z'
const NOW = Date.UTC(2026, 11, 12, 9)

const standing: Sheet = { check: 'none', link: null, tooLarge: false, doing: 'nothing', ready: true, trouble: null, copying: 'idle', stopping: false, canTeam: true, teamReady: true, mode: 'link' as const }

const signedOutAuth = (): AuthApi => ({
  available: false,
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
  it('say what became of a confirm that did not go through, and not that personal accounts cannot', () => {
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
    expect(withAuth(sheet, { hd: null, sessionFailed: true }, true).workspaceUnsure).toBe(true)
    // A Workspace the claims still know is not doubted: team links work with it.
    expect(withAuth(sheet, { hd: 'example.com', sessionFailed: true }, true).workspaceUnsure).toBe(false)
    expect(withAuth(sheet, { hd: null }, true).workspaceUnsure).toBe(false)
  })

  // How the sheet comes to hear of a sign-in at all — the sheet may be open before Firebase has brought the user
  // back — happens in a page, which a server that draws one once has none of. So the wiring is read from the source,
  // as the review's cards are: the sheet subscribes, and every change of who is in is put through `withAuth`.
  it('is followed while the sheet stands open, not only when it opens', () => {
    const [form] = Object.values(import.meta.glob<string>('./ShareForm.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(form).toMatch(/firebaseAuth\(\)\.whenChanged\(\(who\) =>[\s\S]*?withAuth\(sheet, who, firebaseAuth\(\)\.available\)/)
  })
})

const TEAM_ID = 'abcdefghijklmnop'
const TEAM_URL = 'https://sruja-ai.github.io/#s=abcdefghijklmnop'
const TEAM_LINK = { url: TEAM_URL, until: UNTIL, version: 1, publishing: false, conflict: false, note: '', summary: null }

/** The sheet in team mode, where a Workspace is in and team links are real. */
const inTeamMode = (sheet: Partial<Sheet> = {}) => draw({ canTeam: true, teamReady: true, mode: 'team', ...sheet })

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
    expect(inTeamMode({ teamTitle: 'Orders platform' })).toContain('Share a link')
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
    expect(words(inTeamMode({ team: TEAM_LINK }))).toContain('Team links last 90 days by default. Publishing restarts that.')
    expect(words(inTeamMode({ team: TEAM_LINK, teamDays: 30 }))).toContain('Works for 30 days. Publishing restarts that.')
    expect(words(inTeamMode({ team: TEAM_LINK, teamDays: 365 }))).toContain('Works for 365 days. Publishing restarts that.')
    // The first make says what it always said.
    expect(words(inTeamMode())).toContain('Team links last 90 days by default. Your team is the Workspace you signed in to.')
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
    expect(offered(inTeamMode({ team: { ...TEAM_LINK, publishing: true } }))).toContainEqual(['Publishing\u2026', true])
    expect(renderToStaticMarkup(<ShareSheet sheet={{ ...standing, canTeam: true, teamReady: true, mode: 'team', team: TEAM_LINK }} actions={actions} />)).toContain(
      `value="${TEAM_URL}"`,
    )
  })
})

describe('keeping public and team links apart in the sheet', () => {
  const publicLink = { url: LINK, until: UNTIL, changed: false }

  it('shows only the team link and team actions when both a public link and a team link exist', () => {
    const html = inTeamMode({ link: { ...publicLink, changed: true }, team: TEAM_LINK, check: '0x4AAA', ready: false })

    expect(html).toContain(`value="${TEAM_URL}"`)
    expect(html).not.toContain(`value="${LINK.replace(/&/g, '&amp;')}"`)
    expect(words(html)).not.toContain('The diagram has changed since this link was made.')
    expect(html).not.toContain('data-the-check')
    expect(offered(html)).toEqual([
      ['Stop sharing', false],
      ['Copy link', false],
      ['Close', false],
      ['Publish update', false],
    ])
  })

  it('shows only the public link and public actions in Anyone mode even when a team link exists', () => {
    const html = draw({ canTeam: true, teamReady: true, mode: 'link', link: publicLink, team: TEAM_LINK })

    expect(html).toContain(`value="${LINK.replace(/&/g, '&amp;')}"`)
    expect(html).not.toContain(`value="${TEAM_URL}"`)
    expect(offered(html)).toEqual([
      ['Stop sharing', false],
      ['Copy link', false],
      ['Done', false],
    ])
  })

  it('offers Make a link in team mode when only an up-to-date public link exists, without public Copy or Stop', () => {
    const html = inTeamMode({ link: publicLink, check: '0x4AAA', ready: false })

    expect(html).not.toContain(`value="${LINK.replace(/&/g, '&amp;')}"`)
    expect(html).not.toContain('data-the-check')
    expect(offered(html)).toEqual([
      ['Cancel', false],
      ['Make a link', false],
    ])
  })

  it('says teammates and watchers lose a stopped team link', () => {
    const html = inTeamMode({ team: TEAM_LINK, stopping: true })

    expect(words(html)).toContain('Stop this team link? Teammates and watchers will no longer be able to open it.')
  })

  it('picks the active URL for Copy link and keeps the public link when a team link is made', () => {
    const both: Sheet = { ...standing, canTeam: true, teamReady: true, mode: 'team', link: publicLink, team: TEAM_LINK }
    expect(activeUrlOf(both)).toBe(TEAM_URL)
    expect(activeUrlOf({ ...both, mode: 'link' })).toBe(LINK)
    expect(activeUrlOf({ ...standing, mode: 'team', link: publicLink })).toBeNull()

    const afterMake = madeTeamSheet({ ...standing, mode: 'team', link: publicLink }, TEAM_LINK)
    expect(afterMake.link).toEqual(publicLink)
    expect(afterMake.team).toEqual(TEAM_LINK)
  })

  it('stops only the team link in team mode, and only the public link in Anyone mode', async () => {
    const entries = new Map<string, string>()
    const mem: StorageLike = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    shareServiceIs('https://share.example')
    firebaseAuthIs({
      available: true,
      async signInWithGoogle() {
        return null
      },
      async signOut() {},
      current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
      async idToken() {
        return 'a-token'
      },
      whenChanged: () => () => {},
    })
    const deleted: string[] = []
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'DELETE') deleted.push(String(url))
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch)

    try {
      setOrigin('diag-1', { share: TEAM_ID, version: 1 }, mem)
      let current: Sheet = { ...standing, canTeam: true, teamReady: true, mode: 'team', link: publicLink, team: TEAM_LINK, hooks: { list: [], adding: false, url: '', trouble: null } }
      let clearedTeam = false
      await stopActiveShare(
        { mode: 'team', diagramId: 'diag-1', teamId: TEAM_ID },
        (update) => {
          current = update(current)
        },
        () => {
          clearedTeam = true
        },
        mem,
      )

      expect(deleted).toEqual([`https://share.example/s/${TEAM_ID}`])
      expect(clearedTeam).toBe(true)
      expect(originOf('diag-1', mem)).toBeNull()
      expect(current.team).toBeUndefined()
      expect(current.hooks).toBeUndefined()
      expect(current.link).toEqual(publicLink)

      const stopPublic = vi.spyOn(useDiagrams.getState(), 'stopSharing').mockResolvedValue({ ok: true })
      current = { ...standing, mode: 'link', link: publicLink, team: TEAM_LINK }
      await stopActiveShare({ mode: 'link', diagramId: 'diag-1', teamId: TEAM_ID }, (update) => {
        current = update(current)
      })

      expect(stopPublic).toHaveBeenCalledOnce()
      expect(current.link).toBeNull()
      expect(current.team).toEqual(TEAM_LINK)
    } finally {
      vi.restoreAllMocks()
      firebaseAuthIs(signedOutAuth())
      shareServiceIs(null)
      shareFetchIs(fetch)
    }
  })
})

const COPY_ID = 'bbcdefghijklmnop'
const COPY_URL = 'https://sruja-ai.github.io/#s=bbcdefghijklmnop'
/** The link a copy of someone else's was opened from, as the sheet holds it. */
const COPY_LINK = { share: COPY_ID, url: COPY_URL, watching: false, trouble: null }

describe('the watch under the link of a copy', () => {
  it('says where the copy came from, and offers the watch under it', () => {
    const html = inTeamMode({ copy: COPY_LINK })

    expect(html).toContain('The link this copy came from')
    expect(html).toContain(`value="${COPY_URL}"`)
    expect(html).toMatch(/aria-pressed="false"/)
    expect(words(html)).toContain('Watch')
  })

  it('reads Watching while the watch is on', () => {
    const on = inTeamMode({ copy: { ...COPY_LINK, watching: true } })

    expect(on).toMatch(/aria-pressed="true"/)
    expect(words(on)).toContain('Watching')
  })

  it('says what became of the watch where the service said no', () => {
    const said = inTeamMode({ copy: { ...COPY_LINK, trouble: 'The share service did not answer. Try the link again in a moment.' } })

    expect(said).toMatch(/role="status"[^>]*>The share service did not answer/)
  })

  it('belongs to a copy only: not where the link is this person\u2019s own, and not where this diagram came from none', () => {
    expect(words(inTeamMode({ team: TEAM_LINK }))).not.toContain('Watch')
    expect(words(inTeamMode())).not.toContain('Watch')
  })

  // The press turns the label at once and the ask of the service follows it, the way the bar's Watch does.
  // That happens in a page, which a server that draws one once has none of, so the wiring is read from the source.
  it('turns at once, and the ask of the service follows it', () => {
    const [form] = Object.values(import.meta.glob<string>('./ShareForm.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [team] = Object.values(import.meta.glob<string>('./shareTeam.ts', { eager: true, query: '?raw', import: 'default' }))

    expect(form).toMatch(/next \? await watchTeam\(watchedLink\.share, token\) : await unwatchTeam\(watchedLink\.share, token\)/)
    expect(team).toMatch(/listWatching\(token\)/)
  })
})

const HOOK = { n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }
const HOOKS = { list: [HOOK], adding: false, url: '', trouble: null }

describe('the channels the owner tells', () => {
  it('stands under the owner\u2019s own link only: not on a copy, and not where this diagram came from none', () => {
    const own = inTeamMode({ team: TEAM_LINK, hooks: HOOKS })

    expect(words(own)).toContain('Tell a channel')
    expect(own).toContain('id="share-hook-url"')
    expect(words(inTeamMode({ team: TEAM_LINK }))).toContain('Tell a channel')
    expect(words(inTeamMode({ copy: COPY_LINK }))).not.toContain('Tell a channel')
    expect(words(inTeamMode())).not.toContain('Tell a channel')
  })

  it('renders each channel as its host and last four, with a test and a remove, and never the url', () => {
    const html = inTeamMode({ team: TEAM_LINK, hooks: HOOKS })

    expect(words(html)).toContain('hooks.slack.com ····wxyz')
    expect(words(html)).toContain('Send a test')
    expect(words(html)).toContain('Remove')
    // A webhook url is a secret: the service keeps it, the sheet never shows it.
    expect(html).not.toContain('services/T0000')
  })

  it('says of a switched-off channel why it is off', () => {
    const off = inTeamMode({ team: TEAM_LINK, hooks: { ...HOOKS, list: [{ ...HOOK, disabled: true }] } })

    expect(words(off)).toContain('A hook that misses three times in a row is switched off.')
    expect(words(inTeamMode({ team: TEAM_LINK, hooks: HOOKS }))).not.toContain('switched off')
  })

  it('says where an ask of the channels came to nothing', () => {
    const said = inTeamMode({ team: TEAM_LINK, hooks: { ...HOOKS, trouble: 'A link can have at most three channels.' } })

    expect(said).toMatch(/role="status"[^>]*>A link can have at most three channels\./)
  })

  it('holds the add of a channel while it is on its way', () => {
    expect(inTeamMode({ team: TEAM_LINK, hooks: { ...HOOKS, adding: true } })).toMatch(/<button[^>]*disabled=""[^>]*>Adding…</)
    expect(inTeamMode({ team: TEAM_LINK, hooks: HOOKS })).toMatch(/<button[^>]*>Add</)
  })

  // The presses ask the service through the channel flow, and the block's channels are brought once where the
  // owner's block is shown. That happens in a page, which a server that draws one once has none of, so the
  // wiring is read from the source, the way the watch's is.
  it('wires the presses to the asks of the service, and follows only the newest ask', () => {
    const [sheet] = Object.values(import.meta.glob<string>('./ShareSheet.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [form] = Object.values(import.meta.glob<string>('./ShareForm.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(sheet).toMatch(/onClick=\{\(\) => actions\.testHook\(hook\.n\)\}/)
    expect(sheet).toMatch(/onClick=\{\(\) => actions\.removeHook\(hook\.n\)\}/)
    expect(sheet).toMatch(/onClick=\{actions\.addHook\}/)
    expect(form).toMatch(/followHooks\('load', \(\) => loadTeamHooks\(origin\.share\), \{ block: \[\] \}\)/)
    expect(form).toMatch(/followHooks\('load', \(\) => loadTeamHooks\(id\), \{ block: \[\] \}\)/)
    expect(form).toMatch(/followHooks\('add', \(\) => addChannel\(id, hooks\.url\), \{ sentUrl: hooks\.url \}\)/)
    expect(form).toMatch(/followHooks\('remove', \(\) => removeChannel\(id, n\), \{ n \}\)/)
    expect(form).toMatch(/followHooks\('test', \(\) => testChannel\(id, n\), \{ n \}\)/)
    // The Add press disables the button before the request goes out.
    expect(form).toMatch(/adding: true/)
  })
})

/**
 * The flow behind the press, run the way a page runs it: the real stores hold the drawing, a stand-in is signed in,
 * and the service is reached through a line of the test's own. The sheet is told each step as it happens, the way the
 * form tells it, and what is read back is what the sheet would show.
 */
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
  // The flow reports the fields that changed at each step; what is read back is what the sheet would show,
  // each report laid over the one before it, starting from the link the sheet stands on.
  const hear: TeamReport = (change, trouble) => {
    const before = said.at(-1)?.team ?? TEAM_LINK
    said.push({ team: { ...before, ...change }, trouble: trouble ?? null })
  }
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
    // The app's own saves go here too: a landing the keeper refuses must not be what the tests stand on.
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

  it('leaves a note edited while the publish was on its way alone, and still records what was published', async () => {
    const diagramId = await openOrders()
    const sent: { body?: Record<string, unknown> } = {}
    let letSendThrough = () => {}
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && String(url).endsWith(`/s/${TEAM_ID}`)) {
        sent.body = JSON.parse(String(init.body)) as Record<string, unknown>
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
    expect(sent.body?.note).toBe('Add a queue before the store')

    // The note the field holds now is newer than the one the request carried; completing the publish leaves it alone.
    letSendThrough()
    await publishing

    expect(teamLinkRecordOf(TEAM_ID, storage)?.note).toBe('Add a queue before the store')
    expect(last()?.team?.note).toBe('')
    expect(last()?.team?.publishing).toBe(false)
    expect(last()?.team?.version).toBe(2)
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
    // The drawing is emptied the way the app empties one: on the canvas, and then in what is kept.
    await useDiagram.getState().replace(model([], []))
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
    const [form] = Object.values(import.meta.glob<string>('./ShareForm.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [team] = Object.values(import.meta.glob<string>('./shareTeam.ts', { eager: true, query: '?raw', import: 'default' }))

    expect(form).toMatch(/restoredTeamState\(linkRecord\)/)
    expect(team).toMatch(/summary: diff\.summary \}, null\)/)
    expect(form).toMatch(/sheet=\{\{ \.\.\.sheet, ready:/)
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
    const html = renderToStaticMarkup(<ShareSheet sheet={{ ...standing, canTeam: true, teamReady: true, mode: 'team', team: beaten ?? undefined }} actions={actions} />)
    expect(html).toContain('Someone published a newer version just now.')
    expect(html).toMatch(/<button[^>]*>Reload the latest</)
  })

  it('brings the latest back, and clears the conflict', async () => {
    await openOrders()
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).endsWith(`/s/${TEAM_ID}`)) {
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
      if (init?.method === 'GET' && String(url).endsWith(`/s/${TEAM_ID}`)) {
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
 * the test's own. Each ask answers with its outcome; what the sheet would show is read through the settles, the way
 * the form turns outcomes into state.
 */
describe('the channel flow', () => {
  const FIELD_URL = 'https://hooks.slack.com/services/T0000/B0000/wxyz'
  const EMPTY: TeamHooks = { list: [], adding: false, url: '', trouble: null }

  const asHooked = (over: Partial<AuthApi> = {}): AuthApi => ({
    available: true,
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

    const outcome = await addChannel(TEAM_ID, FIELD_URL)

    expect(sent.url).toBe(FIELD_URL)
    expect(sent.auth).toBe('Bearer a-token')
    // What the sheet would show: the channel joined the list it holds now, the field is cleared, nothing is said.
    const shown = hooksFlow().settle({ ...EMPTY, url: FIELD_URL }, 'add', outcome, { sentUrl: FIELD_URL })
    expect(shown.adding).toBe(false)
    expect(shown.url).toBe('')
    expect(shown.list).toEqual([{ n: 3, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }])
    expect(shown.trouble).toBeNull()
  })

  it('says where the address is not one the service may send to, and keeps it in the field', async () => {
    shareFetchIs((async () => new Response(JSON.stringify({ error: 'word' }), { status: 400 })) as unknown as typeof fetch)

    const outcome = await addChannel(TEAM_ID, 'https://evil.example/webhook')

    const shown = hooksFlow().settle({ ...EMPTY, url: 'https://evil.example/webhook' }, 'add', outcome, { sentUrl: 'https://evil.example/webhook' })
    expect(shown.adding).toBe(false)
    expect(shown.url).toBe('https://evil.example/webhook')
    expect(shown.trouble).toBe('That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.')
  })

  it('says where a link already tells three channels', async () => {
    shareFetchIs((async () => new Response(JSON.stringify({ error: 'hooks' }), { status: 400 })) as unknown as typeof fetch)

    const outcome = await addChannel(TEAM_ID, FIELD_URL)

    expect(hooksFlow().settle(EMPTY, 'add', outcome).trouble).toBe('A link can have at most three channels.')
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

    const brought = await loadTeamHooks(TEAM_ID)
    const shown = hooksFlow().settle(EMPTY, 'load', brought)
    expect(shown.list).toHaveLength(2)
    expect(shown.trouble).toBeNull()

    firebaseAuthIs(asHooked({ idToken: async () => null }))
    const refused = await loadTeamHooks(TEAM_ID)
    expect(hooksFlow().settle(EMPTY, 'load', refused)).toEqual({ ...EMPTY, trouble: 'Sign in with a Google Workspace account to make a team link.' })
  })

  it('keeps what was pasted where the add has no sign-in to stand on, and says so', async () => {
    firebaseAuthIs(asHooked({ idToken: async () => null }))

    const outcome = await addChannel(TEAM_ID, FIELD_URL)

    const shown = hooksFlow().settle({ ...EMPTY, url: FIELD_URL }, 'add', outcome, { sentUrl: FIELD_URL })
    expect(shown.adding).toBe(false)
    expect(shown.url).toBe(FIELD_URL)
    expect(shown.trouble).toBe('Sign in with a Google Workspace account to make a team link.')
  })

  // The block comes up with the owner's link, wherever the link is restored or first made — before, and
  // independently of, whatever the fetch of the channels hears back. That happens in a page, which a server that
  // draws one once has none of, so the wiring is read from the source, the way the watch's is.
  it('sets the channel block beside the owner\u2019s link, so the field takes typing before the list lands', () => {
    const [form] = Object.values(import.meta.glob<string>('./ShareForm.tsx', { eager: true, query: '?raw', import: 'default' }))
    const [team] = Object.values(import.meta.glob<string>('./shareTeam.ts', { eager: true, query: '?raw', import: 'default' }))

    expect(form).toMatch(/team: restoredTeam \?\? undefined,[\s\S]*?hooks: restoredTeam \? emptyHooks\(\) : undefined/)
    expect(team).toMatch(/doing: 'nothing', team: own, hooks: emptyHooks\(\)/)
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

    const sent = await testChannel(TEAM_ID, 2)

    expect(posts).toHaveLength(1)
    expect(hooksFlow().settle(hooks, 'test', sent).trouble).toBeNull()

    const refused = await testChannel(TEAM_ID, 1)

    expect(hooksFlow().settle(hooks, 'test', refused).trouble).toBe('The channel did not take the message. Check the webhook URL, or make a new one.')
  })

  it('does not add a channel a load has already brought back', async () => {
    const flow = hooksFlow()
    const add = deferred<HooksOutcome>()
    flow.beginLoad([])
    // The load answers first, and already carries channel 2: the service saw the add before the read.
    const afterLoad = flow.settle({ ...EMPTY }, 'load', { ok: true, list: [{ ...HOOK, n: 1 }, { ...HOOK, n: 2 }] })

    // The pending add of channel 2 resolves afterwards.
    add.resolve({ ok: true, hook: { ...HOOK, n: 2 } })
    const settled = flow.settle(afterLoad, 'add', await add.promise, { sentUrl: FIELD_URL })

    expect(settled.list.map((hook) => hook.n)).toEqual([1, 2])
  })

  it('keeps a URL typed while the first load is on its way', async () => {
    const flow = hooksFlow()
    const load = deferred<HooksOutcome>()
    const at = flow.beginLoad([])
    const typed = { ...EMPTY, url: FIELD_URL }

    load.resolve({ ok: true, list: [HOOK] })
    const settled = flow.settle(typed, 'load', await load.promise)

    expect(settled.url).toBe(FIELD_URL)
    expect(settled.list).toEqual([HOOK])
    expect(flow.loadIsCurrent(at)).toBe(true)
  })

  it('applies an add whenever it lands, even beside a load that started earlier', async () => {
    const flow = hooksFlow()
    flow.beginLoad([])
    const adding = { ...EMPTY, adding: true }

    const settled = flow.settle(adding, 'add', { ok: true, hook: HOOK })

    expect(settled.list).toEqual([HOOK])
    expect(settled.adding).toBe(false)
  })

  it('keeps a newer URL typed while an add was on its way, and clears the field it sent', async () => {
    const flow = hooksFlow()
    const add = deferred<HooksOutcome>()
    const sent = { ...EMPTY, url: FIELD_URL, adding: true }

    // The person edits the field to a second address before the first add answers.
    const edited = { ...sent, url: 'https://hooks.slack.com/services/T0000/B0000/other' }
    add.resolve({ ok: true, hook: HOOK })
    const settledAdd = flow.settle(edited, 'add', await add.promise, { sentUrl: FIELD_URL })
    expect(settledAdd.url).toBe('https://hooks.slack.com/services/T0000/B0000/other')

    // Where the field still holds what was sent, the add clears it.
    const settledSent = flow.settle(sent, 'add', { ok: true, hook: HOOK }, { sentUrl: FIELD_URL })
    expect(settledSent.url).toBe('')
  })

  it('applies two adds in flight at once, neither lost', () => {
    const flow = hooksFlow()
    const first = flow.settle({ ...EMPTY, adding: true }, 'add', { ok: true, hook: { ...HOOK, n: 1 } })
    const second = flow.settle(first, 'add', { ok: true, hook: { ...HOOK, n: 2 } })

    expect(second.list).toEqual([{ ...HOOK, n: 1 }, { ...HOOK, n: 2 }])
  })

  it('answers a remove from the list it is shown in, without reading the list again', async () => {
    const flow = hooksFlow()
    const gone = deferred<HooksOutcome>()
    const block = { ...HOOKS, list: [{ ...HOOK, n: 1 }, { ...HOOK, n: 2 }] }

    gone.resolve({ ok: true })
    const settled = flow.settle(block, 'remove', await gone.promise, { n: 1 })

    expect(settled.list).toEqual([{ ...HOOK, n: 2 }])
    expect(settled.trouble).toBeNull()
  })

  it('keeps an add that landed while a load was out, when that load answers last', async () => {
    const flow = hooksFlow()
    const load = deferred<HooksOutcome>()
    // The load starts over an empty block.
    const at = flow.beginLoad([])
    // An add answers while the load is out; the block now holds channel 2.
    const added = flow.settle({ ...EMPTY, url: FIELD_URL, adding: true }, 'add', { ok: true, hook: { ...HOOK, n: 2 } }, { sentUrl: FIELD_URL })
    // The load answers last with what it read: channel 1.
    load.resolve({ ok: true, list: [{ ...HOOK, n: 1 }] })
    const settled = flow.settle(added, 'load', await load.promise)

    expect(flow.loadIsCurrent(at)).toBe(true)
    expect(settled.list.map((hook) => hook.n)).toEqual([1, 2])
  })

  it('does not resurrect a channel removed while a load was out', async () => {
    const flow = hooksFlow()
    const load = deferred<HooksOutcome>()
    const at = flow.beginLoad([{ ...HOOK, n: 1 }, { ...HOOK, n: 3 }])
    // Channel 3 is removed while the load is out.
    const removed = flow.settle({ ...HOOKS, list: [{ ...HOOK, n: 1 }, { ...HOOK, n: 3 }] }, 'remove', { ok: true }, { n: 3 })
    // The load answers last, from a read that still saw channel 3.
    load.resolve({ ok: true, list: [{ ...HOOK, n: 1 }, { ...HOOK, n: 3 }] })
    const settled = flow.settle(removed, 'load', await load.promise)

    expect(flow.loadIsCurrent(at)).toBe(true)
    expect(settled.list.map((hook) => hook.n)).toEqual([1])
  })

  it('drops only a superseded load, so its list cannot stand over a later mutation', () => {
    const flow = hooksFlow()
    const at = flow.beginLoad([{ ...HOOK, n: 1 }])

    flow.beginLoad([])
    expect(flow.loadIsCurrent(at)).toBe(false)
  })

  it('takes a channel away, and answers from the list the block holds, reading it no more', async () => {
    const rest = { n: 2, host: 'chat.googleapis.com', last4: 'Aaaa', failures: 0, disabled: false }
    const asks: string[] = []
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      const at = String(url)
      if (init?.method === 'DELETE' && at.endsWith(`/s/${TEAM_ID}/hooks/1`)) {
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer a-token')
        asks.push(at)
        return new Response('null', { status: 200 })
      }
      asks.push(at)
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)
    const hooks: TeamHooks = { list: [{ n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }, rest], adding: false, url: FIELD_URL, trouble: null }

    const outcome = await removeChannel(TEAM_ID, 1)

    expect(asks).toHaveLength(1)
    const shown = hooksFlow().settle(hooks, 'remove', outcome, { n: 1 })
    expect(shown.list).toEqual([rest])
    expect(shown.trouble).toBeNull()
  })
})
