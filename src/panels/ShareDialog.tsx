import { Bell, BellRing, Check, Copy, Download, Link } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { personCheck } from '../io/personCheck.ts'
import type { PersonCheck as CheckApi } from '../io/personCheck.ts'
import { compareDesigns, diffDesigns, landingBlockOf, otherPacksOf, summarizeChanges } from '../io/compare.ts'
import type { Landing } from '../io/compare.ts'
import { addTeamHook, endTeamShare, fetchTeamHead, fetchTeamShare, fetchTeamVersion, askShareService, linkTo, listTeamHooks, listWatching, newShareId, removeTeamHook, sendTeamShare, testTeamHook, unwatchTeam, watchTeam, whyNot } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { isBag as isRecord } from '../model/guards.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { MyLinks } from './MyLinks.tsx'
import { shareOf } from '../io/shareRecords.ts'
import { copyText } from '../io/systemClipboard.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { restoredTeamState, setOrigin, forgetOrigin, setTeamLinkRecord, teamLinkRecordOf, originOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { resolvedTheme, systemPrefersDark } from '../state/theme.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { NOTHING_ASKED, worksUntil } from './share.ts'
import type { ShareActions, ShareSheet as Sheet, TeamHooks, TeamPublish } from './share.ts'

/**
 * The sheet for giving the open diagram a link: one that anyone can open as a copy of their own. What is said about
 * a link, and what can be done with it, is said here, where the person is looking, and not in a message behind the
 * sheet. Nothing is sent until a link is asked for.
 */

/** How long the Copy button says it has copied. */
const COPIED_FOR = 2000

/**
 * What the sheet knows of the sign-in, brought up to date with who is in now. A Workspace account (it has an `hd`)
 * unlocks team links; a personal one, or no one, does not. A sign-in whose confirm left the Workspace untrusted is
 * said differently under the choice: not as if the account were personal. The sheet is followed like this wherever
 * the sign-in changes under it — the person may sign in from inside this very sheet, in My links.
 */
export function withAuth(sheet: Sheet, who: Pick<SignedIn, 'hd' | 'sessionFailed'> | null, available: boolean): Sheet {
  return { ...sheet, canTeam: available, teamReady: Boolean(who?.hd), workspaceUnsure: who?.sessionFailed === true && !who.hd }
}

/** Whether the service asks for the proof of a person before it keeps a share. */
const asksPerson = (check: Sheet['check']): check is string => check !== 'asking' && check !== 'none' && check !== 'no-answer'

/** What is said where an ask of the service wants a sign-in it did not get. */
const SIGN_IN_FIRST = 'Sign in with a Google Workspace account to make a team link.'

/** What is said where the address pasted for a channel is not one the service may send to: the channel's own incoming webhook url is what is wanted there. */
const NOT_A_WEBHOOKS = 'That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.'

/** The owner's channels block as it stands before anything is heard back: an empty list, an empty field, nothing said. */
const emptyHooks = (): TeamHooks => ({ list: [], adding: false, url: '', trouble: null })

/** What is said where what this browser kept of its last publish cannot be read: nothing goes out blind, and the latest, fetched anew, takes its place. */
const RECORD_UNREADABLE = 'What this browser kept of the last publish could not be read. Reload the latest, then publish again.'

/** What is said where the reload brought the latest back: it opens beside this drawing, and choosing what to keep is left to the person. */
const THE_LATEST_BESIDE = 'The latest opens beside this one; bring over what you want to keep.'

/** The drawing a team link carries as its own: the model alone where the link holds one, the first of them where it holds several. */
const mainModelOf = (parsed: unknown): Model => {
  if (isRecord(parsed) && Array.isArray(parsed.nodes)) return parsed as Model
  const diagrams = isRecord(parsed) ? parsed.diagrams : undefined
  const first = Array.isArray(diagrams) && isRecord(diagrams[0]) && isRecord(diagrams[0].model) ? diagrams[0].model : null
  return (first ?? emptyModel()) as Model
}

const mainDiagramIdOf = (parsed: unknown, fallback: string): string => {
  const diagrams = isRecord(parsed) ? parsed.diagrams : undefined
  return Array.isArray(diagrams) && isRecord(diagrams[0]) && typeof diagrams[0].id === 'string' && diagrams[0].id !== '' ? diagrams[0].id : fallback
}

/** How the sheet hears of a publish as it goes along: the team block as it now stands, and why an ask came to nothing, where it did. */
export type TeamSaid = (team: TeamPublish, trouble?: string | null) => void

/**
 * Publishes the next version of the sheet's own team link. The summary the watchers will be told is worked out first,
 * from the version this browser last published (fetched again where its record is gone, or the sheet has heard of a
 * newer one), and put on the sheet before the send. The send names that version, so a publish beaten by a newer one
 * comes back as such and the sheet says so, with the latest on offer; a publish that went out is remembered with the
 * version and note it carried, so the next one stands on it.
 */
export async function publishTeamUpdate(
  what: { id: string; diagramId: string; title: string; days: 30 | 90 | 365; note: string; team: TeamPublish },
  say: TeamSaid,
  storage: StorageLike = pageStorage(),
): Promise<void> {
  say({ ...what.team, publishing: true, conflict: false, summary: null })
  try {
    const token = await firebaseAuth().idToken()
    if (!token) {
      say({ ...what.team, publishing: false }, SIGN_IN_FIRST)
      return
    }
    let record = teamLinkRecordOf(what.id, storage)
    const prior = record
    if (record === null || (what.team.version !== null && what.team.version > record.version)) {
      let at = what.team.version ?? record?.version ?? null
      if (at === null) {
        const head = await fetchTeamHead(what.id, token)
        if (head.ok) at = head.value.version
      }
      if (at !== null) {
        const was = await fetchTeamVersion(what.id, at, token)
        if (was.ok) {
          // A version's own answer carries no title or lifetime, so the record keeps what this browser knew, or what this sheet would send.
          record = { version: at, note: was.value.note, summary: was.value.summary, diagramJson: JSON.stringify(was.value.diagram), publishedAt: was.value.publishedAt, title: prior?.title ?? what.title, days: prior?.days ?? what.days }
          setTeamLinkRecord(what.id, record, storage)
        }
      }
    }
    // A link this sheet knows a version of is published on that version, never blind: where no base can be read for it, nothing goes out.
    if (record === null && what.team.version !== null) {
      say({ ...what.team, publishing: false }, RECORD_UNREADABLE)
      return
    }

    // The change is said from the drawing as it went out to the drawing as it stands, both read as the team link reads.
    const teamJson = useDiagrams.getState().toTeamJson()
    const parsedTeam = JSON.parse(teamJson) as unknown
    const after = mainModelOf(parsedTeam)
    const base = record === null ? after : mainModelOf(JSON.parse(record.diagramJson))
    const packs = await otherPacksOf(after)
    // A connection that went, or one whose ends moved, is named from the drawing it stands in first, then from the
    // one it came from: a block the later version dropped is still a name, never a raw id.
    const named = (drawing: Model) => {
      const blocks = new Map(drawing.nodes.map((node) => [node.id, node.name]))
      const labelled = new Map(drawing.edges.map((edge) => [edge.id, edge.label ?? '']))
      return (id: string) => blocks.get(id) ?? labelled.get(id) ?? ''
    }
    const inAfter = named(after)
    const inBase = named(base)
    const names = (id: string) => inAfter(id) || inBase(id)
    const diff = diffDesigns(base, after)
    const summary = summarizeChanges(diff, compareDesigns(base, after, packs, packs), names).join('\n')
    const block = landingBlockOf(diff)
    const structural = block !== null || diff.blocksRemoved.length > 0 || diff.connectionsRemoved.length > 0
    const landing: Landing | undefined = structural ? { diagram: mainDiagramIdOf(parsedTeam, what.diagramId), ...(block ? { block } : {}) } : undefined
    // What the watchers will be told stands on the sheet before the send goes out.
    say({ ...what.team, publishing: true, conflict: false, summary })

    const made = await sendTeamShare(
      what.id,
      {
        title: what.title,
        days: what.days,
        diagram: parsedTeam,
        note: what.note,
        summary,
        lastSeen: record?.version ?? null,
        ...(landing !== undefined ? { landing } : {}),
      },
      token,
    )
    if (made.ok) {
      const version = made.value.version ?? (record?.version ?? 0) + 1
      // The record keeps the title and lifetime this publish went out under, so the sheet that opens next sends them again.
      setTeamLinkRecord(
        what.id,
        {
          version,
          note: what.note,
          summary,
          ...(landing !== undefined ? { landing } : {}),
          diagramJson: teamJson,
          publishedAt: made.value.publishedAt ?? new Date().toISOString(),
          title: what.title,
          days: what.days,
        },
        storage,
      )
      setOrigin(what.diagramId, { share: what.id, version }, storage)
      // The trouble said of an earlier try is cleared with the success, so a stale reason never outlives it.
      say({ ...what.team, until: made.value.expiresAt, version, publishing: false, conflict: false, note: what.note, summary }, null)
      return
    }
    if (made.reason === 'version') {
      // Beaten by a newer publish: the sheet says so, and the latest stays on offer below.
      say({ ...what.team, publishing: false, conflict: true, summary })
      return
    }
    say(
      { ...what.team, publishing: false, summary },
      made.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : whyNot(made.reason, 'publish'),
    )
  } catch {
    // Nothing leaves the sheet hanging busy, whatever went wrong on the way: the publish is stood down, and the way back is said.
    say({ ...what.team, publishing: false, conflict: false, summary: null }, RECORD_UNREADABLE)
  }
}

/**
 * Brings the sheet back onto the latest published version, where a publish was beaten by one: the link is fetched
 * again with the version it has come to, the record this browser stands on moves to it, and the fetched latest is
 * opened beside the drawing on the canvas — which is still the older one, and a next publish said from it alone
 * would quietly undo the publish that got there first. What to keep over is the person's to choose. A fetch that
 * comes to nothing leaves the conflict standing, so the way back is offered again.
 */
export async function reloadLatestTeam(what: { id: string; team: TeamPublish }, say: TeamSaid, storage: StorageLike = pageStorage()): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.team, publishing: false }, SIGN_IN_FIRST)
    return
  }
  const fetched = await fetchTeamShare(what.id, token)
  if (!fetched.ok) {
    say({ ...what.team }, whyNot(fetched.reason, 'open'))
    return
  }
  const record = teamLinkRecordOf(what.id, storage)
  const version = fetched.value.version ?? record?.version ?? what.team.version ?? null
  if (version !== null) {
    setTeamLinkRecord(
      what.id,
      {
        version,
        note: record?.note ?? '',
        summary: record?.summary ?? '',
        diagramJson: JSON.stringify(fetched.value.diagram),
        publishedAt: record?.publishedAt ?? new Date().toISOString(),
        // The link's own answer carries its title; the lifetime is not in the answer, so what the record kept stands.
        title: fetched.value.title || record?.title || '',
        days: record?.days ?? 90,
      },
      storage,
    )
  }
  const opened = version !== null ? await useDiagrams.getState().openTeamVersion(what.id, version, JSON.stringify(fetched.value.diagram)) : false
  say(
    { ...what.team, until: fetched.value.expiresAt, ...(version !== null ? { version } : {}), conflict: false, summary: null },
    opened ? THE_LATEST_BESIDE : undefined,
  )
}

/** How the channels block hears of each step: the block as it now stands, with why an ask came to nothing said in it. */
export type HooksSaid = (hooks: TeamHooks) => void

/**
 * Brings the channels the owner's team link is told on onto the sheet. Asked once, where the owner's block is
 * shown; without a sign-in nothing can be asked of the service, and that is said where the block is — the block
 * itself is on the sheet already, put there beside the link, so the field takes typing whatever became of the ask.
 */
export async function loadTeamHooks(id: string, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...emptyHooks(), trouble: SIGN_IN_FIRST })
    return
  }
  const heard = await listTeamHooks(id, token)
  say(
    heard.ok
      ? { list: heard.value, adding: false, url: '', trouble: null }
      : { list: [], adding: false, url: '', trouble: whyNot(heard.reason, 'publish') },
  )
}

/**
 * Tells the team link on one more channel, the webhook url taken from the field. On ok the channel joins the list
 * and the field is cleared. Where the service would not take the address, that is said where the block is, and the
 * field keeps what was pasted so it can be set right.
 */
export async function addChannel(what: { id: string; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const url = what.hooks.url
  say({ ...what.hooks, adding: true, trouble: null })
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, adding: false, trouble: SIGN_IN_FIRST })
    return
  }
  const made = await addTeamHook(what.id, url, token)
  if (made.ok) {
    say({ list: [...what.hooks.list, made.value], adding: false, url: '', trouble: null })
    return
  }
  say({ ...what.hooks, adding: false, trouble: made.reason === 'word' ? NOT_A_WEBHOOKS : whyNot(made.reason, 'publish') })
}

/** Sends the test message to one channel, so its url can be tried without a publish. */
export async function testChannel(what: { id: string; n: number; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, trouble: SIGN_IN_FIRST })
    return
  }
  const back = await testTeamHook(what.id, what.n, token)
  say(back.ok ? { ...what.hooks, trouble: null } : { ...what.hooks, trouble: whyNot(back.reason, 'publish') })
}

/** Takes one channel away, and brings the list back to what the service keeps now. */
export async function removeChannel(what: { id: string; n: number; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, trouble: SIGN_IN_FIRST })
    return
  }
  const gone = await removeTeamHook(what.id, what.n, token)
  if (!gone.ok) {
    say({ ...what.hooks, trouble: whyNot(gone.reason, 'publish') })
    return
  }
  const heard = await listTeamHooks(what.id, token)
  say(heard.ok ? { ...what.hooks, list: heard.value, trouble: null } : { ...what.hooks, trouble: whyNot(heard.reason, 'publish') })
}

/** The URL Copy link puts on the clipboard for the active mode, or null when that mode has no link yet. */
export function activeUrlOf(sheet: Pick<Sheet, 'mode' | 'link' | 'team'>): string | null {
  return sheet.mode === 'team' ? (sheet.team?.url ?? null) : (sheet.link?.url ?? null)
}

/** Updates the sheet after a team link is made, keeping any existing public link untouched. */
export function madeTeamSheet(sheet: Sheet, own: TeamPublish): Sheet {
  return { ...sheet, doing: 'nothing', team: own, hooks: emptyHooks(), trouble: null }
}

/** Stops the active mode's link (team or public) without touching the other mode's link. */
export async function stopActiveShare(
  what: { mode: 'link' | 'team'; diagramId: string; teamId: string | null },
  apply: (update: (sheet: Sheet) => Sheet) => void,
  onTeamStopped?: () => void,
  storage: StorageLike = pageStorage(),
): Promise<void> {
  if (what.mode === 'team') {
    if (!what.teamId) return
    apply((sheet) => ({ ...sheet, doing: 'ending', stopping: false, trouble: null }))
    const token = await firebaseAuth().idToken()
    if (!token) {
      apply((sheet) => ({ ...sheet, doing: 'nothing', trouble: SIGN_IN_FIRST }))
      return
    }
    const ended = await endTeamShare(what.teamId, token)
    if (!ended.ok) {
      apply((sheet) => ({
        ...sheet,
        doing: 'nothing',
        trouble: ended.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : whyNot(ended.reason, 'stop'),
      }))
      return
    }
    forgetOrigin(what.diagramId, storage)
    onTeamStopped?.()
    apply((sheet) => ({ ...sheet, doing: 'nothing', team: undefined, hooks: undefined, copying: 'idle' }))
    return
  }
  apply((sheet) => ({ ...sheet, doing: 'ending', stopping: false, trouble: null }))
  const ended = await useDiagrams.getState().stopSharing()
  apply((sheet) =>
    ended.ok ? { ...sheet, doing: 'nothing', link: null, copying: 'idle' } : { ...sheet, doing: 'nothing', trouble: whyNot(ended.reason, 'stop') },
  )
}

export function ShareDialog() {
  const open = useUi((state) => state.sharing)
  // Each time it opens, it starts again from what is known now.
  if (!open) return null
  return <ShareForm />
}

/**
 * The sheet itself. Everything it shows is given to it, so it can be drawn in any state it can be in; the part that
 * asks the share service is above it. `children` is the check that a person is here, drawn where the service asks for it.
 */
export function ShareSheet({ sheet, actions, children }: { sheet: Sheet; actions: ShareActions; children?: ReactNode }) {
  const { link } = sheet
  const isTeam = sheet.mode === 'team'
  // The comments of the drawing go with the link, the file being what the link carries. A comment has a name in it,
  // which is worth knowing before the link is sent to anyone.
  const commentCount = useDiagram((state) => state.model.comments?.length ?? 0)
  const busy = sheet.doing !== 'nothing'
  // Nothing can be made where the diagram is too large or the service said nothing.
  const nothingToMake = sheet.tooLarge || sheet.check === 'no-answer'
  // A proof is wanted only for an anonymous link that is about to be made, or brought up to date.
  const upToDate = !isTeam && link !== null && !link.changed
  // The team link of this sheet's own, in team mode: there the next version is published from.
  const own = isTeam ? (sheet.team ?? null) : null
  // The link the active mode acts on (Copy link, Stop sharing): never the public link while in team mode, or vice versa.
  const active = isTeam ? own : link
  const lines = own?.summary?.split('\n').filter((line) => line !== '') ?? []

  const title = own ? (sheet.teamTitle?.trim() ? `Publish update to ${sheet.teamTitle.trim()}` : 'Publish update') : 'Share a link'

  return (
    <Dialog title={title} onClose={actions.close}>
      <div className="share">
        <MyLinks
          onOpen={(id) => {
            void copyText(linkTo(window.location.href, { id, key: null }))
          }}
        />
        {!nothingToMake && sheet.canTeam && (
          <div className="share__modes" role="radiogroup" aria-label="Who can open the link">
            <label className="share__mode">
              <input
                id="share-mode-link"
                type="radio"
                name="share-mode"
                checked={sheet.mode === 'link'}
                onChange={() => actions.setMode('link')}
              />
              <span className="share__mode-words">
                <strong>Anyone with the link</strong>
                <span>Encrypted before it leaves this browser. We cannot read it.</span>
              </span>
            </label>
            <label className="share__mode">
              <input
                id="share-mode-team"
                type="radio"
                name="share-mode"
                checked={sheet.mode === 'team'}
                disabled={!sheet.teamReady}
                onChange={() => actions.setMode('team')}
              />
              <span className="share__mode-words">
                <strong>Only my team</strong>
                <span>Stored so signed-in teammates can open it. We can read that one.</span>
                {!sheet.teamReady && sheet.workspaceUnsure && (
                  <span className="share__note">We signed you in, but could not confirm your Workspace just now, so team links stay off. Try signing in again above.</span>
                )}
                {!sheet.teamReady && !sheet.workspaceUnsure && (
                  <span className="share__note">Sign in with a Google Workspace account to make a team link. Personal accounts cannot.</span>
                )}
              </span>
            </label>
          </div>
        )}
        {!nothingToMake && sheet.canTeam && sheet.mode === 'team' && (
          <div className="share__team">
            <label className="field">
              <span className="field__label">Title</span>
              <input
                id="share-title"
                className="text-input"
                maxLength={200}
                value={sheet.teamTitle ?? ''}
                onChange={(event) => actions.setTeamTitle(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">How long the link works</span>
              <select
                id="share-days"
                className="text-input"
                value={sheet.teamDays ?? 90}
                onChange={(event) => actions.setTeamDays(Number(event.target.value) as 30 | 90 | 365)}
              >
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={365}>365 days</option>
              </select>
            </label>
            {own && (
              <label className="field">
                <span className="field__label">The link</span>
                <input id="share-team-link" className="text-input share__link" readOnly value={own.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
            )}
            {own ? (
              <>
                <label className="field">
                  <span className="field__label">What changed, in a line</span>
                  <input
                    id="share-note"
                    className="text-input"
                    maxLength={140}
                    placeholder="e.g. Payments now writes to the outbox."
                    value={own.note}
                    onChange={(event) => actions.setTeamNote(event.target.value)}
                  />
                </label>
                <p className="share__note">
                  {(sheet.teamDays ?? 90) === 90
                    ? 'Team links last 90 days by default. Publishing restarts that.'
                    : `Works for ${sheet.teamDays} days. Publishing restarts that.`}
                </p>
                {lines.length > 0 && (
                  <>
                    <p className="share__note">Watchers will be told:</p>
                    <ul className="share__summary">
                      {lines.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </>
                )}
                {own.conflict && (
                  <div className="share__conflict">
                    <p className="share__note is-warning" role="status">
                      Someone published a newer version just now.
                    </p>
                    <button type="button" className="button" disabled={own.publishing} onClick={actions.reloadLatest}>
                      Reload the latest
                    </button>
                  </div>
                )}
                {/* The channels a publish is told on (W.4). The owner sets them, on their own link only; the url of
                   a channel is a secret the service keeps, so a channel is named by its host and last four alone. */}
                <div className="share__hooks">
                  <p className="share__note">
                    <strong>Tell a channel</strong>
                  </p>
                  <label className="field">
                    <span className="field__label">Incoming webhook URL</span>
                    <input
                      id="share-hook-url"
                      className="text-input"
                      value={sheet.hooks?.url ?? ''}
                      onChange={(event) => actions.setHookUrl(event.target.value)}
                    />
                  </label>
                  <button type="button" className="button" disabled={sheet.hooks?.adding === true} onClick={actions.addHook}>
                    {sheet.hooks?.adding === true ? 'Adding…' : 'Add'}
                  </button>
                  {(sheet.hooks?.list ?? []).map((hook) => (
                    <div key={hook.n} className="share__hook">
                      <span className="share__hook-name">
                        {hook.host} ····{hook.last4}
                      </span>
                      <button type="button" className="button" onClick={() => actions.testHook(hook.n)}>
                        Send a test
                      </button>
                      <button type="button" className="button" onClick={() => actions.removeHook(hook.n)}>
                        Remove
                      </button>
                      {hook.disabled && <p className="share__note is-warning">A hook that misses three times in a row is switched off.</p>}
                    </div>
                  ))}
                  {sheet.hooks?.trouble != null && (
                    <p className="share__note is-warning" role="status">
                      {sheet.hooks.trouble}
                    </p>
                  )}
                </div>
              </>
            ) : sheet.copy ? (
              <>
                {/* A copy of someone else's link says where it came from, and the Watch stands under it. The owner
                   needs none here: they watch their own links from the start, and stop from the Watching list in My
                   links, where every watched row carries a Stop of its own. */}
                <label className="field">
                  <span className="field__label">The link this copy came from</span>
                  <input id="share-copy-link" className="text-input share__link" readOnly value={sheet.copy.url} onFocus={(event) => event.currentTarget.select()} />
                </label>
                <button
                  type="button"
                  className={sheet.copy.watching ? 'button is-on' : 'button'}
                  aria-pressed={sheet.copy.watching}
                  onClick={actions.toggleCopyWatch}
                >
                  {sheet.copy.watching ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
                  {sheet.copy.watching ? 'Watching' : 'Watch'}
                </button>
                {sheet.copy.trouble !== null && (
                  <p className="share__note is-warning" role="status">
                    {sheet.copy.trouble}
                  </p>
                )}
              </>
            ) : (
              <p className="share__note">Team links last 90 days by default. Your team is the Workspace you signed in to.</p>
            )}
          </div>
        )}
        {!nothingToMake && commentCount > 0 && (
          <p className="dialog__text">
            {commentCount} {commentCount === 1 ? 'comment goes' : 'comments go'} with the link. A comment carries the name of whoever wrote it.
          </p>
        )}

        {sheet.tooLarge ? (
          <p className="share__note is-warning" role="status">
            This diagram is larger than a link can hold. Download it and send the file instead.
          </p>
        ) : sheet.check === 'no-answer' ? (
          <p className="share__note is-warning" role="status">
            {sheet.trouble}
          </p>
        ) : (
          <>
            {!isTeam && link && (
              <label className="field">
                <span className="field__label">The link</span>
                {/* Selected as a whole on focus, so the usual keys copy it where the browser will not be asked to. */}
                <input id="share-link" className="text-input share__link" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
            )}
            {sheet.stopping ? (
              <p className="share__note" role="status">
                {isTeam
                  ? 'Stop this team link? Teammates and watchers will no longer be able to open it.'
                  : 'Stop this link? Anyone who has it will no longer be able to open the diagram.'}
              </p>
            ) : (
              !isTeam && (
                <>
                  {link && <p className="share__note">{worksUntil(link.until)}</p>}
                  {/* Apart from when the link works until, and in the colour of something to see to. */}
                  {link?.changed && <p className="share__note is-warning">The diagram has changed since this link was made.</p>}
                  {asksPerson(sheet.check) && !upToDate && children}
                </>
              )
            )}
            {sheet.trouble && (
              <p className="share__note is-warning" role="status">
                {sheet.trouble}
              </p>
            )}
          </>
        )}

        <div className="dialog__actions">
          {sheet.stopping ? (
            <>
              <button type="button" className="button" onClick={actions.keep}>
                Keep it
              </button>
              <span className="dialog__spacer" />
              <button type="button" className="button button--danger" onClick={actions.stop}>
                Stop the link
              </button>
            </>
          ) : (
            <>
              {active && (
                <button type="button" className="button" disabled={busy} onClick={actions.askToStop}>
                  Stop sharing
                </button>
              )}
              <span className="dialog__spacer" />
              {sheet.tooLarge && (
                <button type="button" className="button" onClick={actions.download}>
                  <Download size={14} aria-hidden="true" />
                  Download the file
                </button>
              )}
              {active && (
                <button type="button" className="button" onClick={actions.copy}>
                  {sheet.copying === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {sheet.copying === 'copied' ? 'Copied' : 'Copy link'}
                </button>
              )}
              {sheet.doing === 'ending' ? (
                <button type="button" className="button button--primary" disabled>
                  Stopping…
                </button>
              ) : (
                <>
                  {/* How to leave: with nothing to make, "Close"; with an existing team link, "Close"; with an up-to-date public link, "Done"; with none in the active mode, "Cancel". */}
                  {nothingToMake ? (
                    <button type="button" className="button" onClick={actions.close}>
                      Close
                    </button>
                  ) : isTeam ? (
                    own ? (
                      <button type="button" className="button" onClick={actions.close}>
                        Close
                      </button>
                    ) : (
                      <button type="button" className="button" disabled={busy} onClick={actions.close}>
                        Cancel
                      </button>
                    )
                  ) : link ? (
                    upToDate && (
                      <button type="button" className="button" onClick={actions.close}>
                        Done
                      </button>
                    )
                  ) : (
                    <button type="button" className="button" disabled={busy} onClick={actions.close}>
                      Cancel
                    </button>
                  )}
                  {!nothingToMake && !upToDate && !own && (
                    <button type="button" className="button button--primary" disabled={busy || !(isTeam ? sheet.teamReady : sheet.ready)} onClick={actions.make}>
                      <Link size={14} aria-hidden="true" />
                      {sheet.doing === 'sending' ? 'Sending…' : !isTeam && link ? 'Update link' : 'Make a link'}
                    </button>
                  )}
                  {own && (
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={own.publishing || !sheet.teamReady}
                      onClick={() => actions.publishTeam(own.note)}
                    >
                      {own.publishing ? 'Publishing…' : 'Publish update'}
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {sheet.copying !== 'idle' && sheet.doing !== 'ending' && (
            // Read out as it changes, so the result of the copy is known without looking for it.
            <span className={sheet.copying === 'refused' ? 'share__note is-warning' : 'share__note'} role="status">
              {sheet.copying === 'copied' && 'The link is on the clipboard. Paste it anywhere.'}
              {sheet.copying === 'refused' && 'The browser would not let the link be copied. Select it in the box and copy it yourself.'}
            </span>
          )}
        </div>
      </div>
    </Dialog>
  )
}

/** Asks the service what it wants, keeps the sheet up to date, and does what the sheet is asked to do. */
function ShareForm() {
  const empty = useDiagram((state) => state.model.nodes.length === 0)
  const [sheet, setSheet] = useState<Sheet>(NOTHING_ASKED)
  const [mode, setMode] = useState<'link' | 'team'>('link')
  const [teamTitle, setTeamTitle] = useState('')
  const [teamDays, setTeamDays] = useState<30 | 90 | 365>(90)
  // The name of this diagram's own team link, kept beside the sheet so a publish names it without reading it out of the link again.
  const teamId = useRef<string | null>(null)
  // The proof that a person is here, where the service asks for one. It is good for one ask of the service.
  const [proof, setProof] = useState<string | null>(null)
  // Goes up by one each time a proof was used, so that the check is made again.
  const [asks, setAsks] = useState(0)
  const close = () => useUi.getState().setSharing(false)
  const diagram = useRef(useDiagrams.getState().id)
  // How the channels block hears of each step: the block is replaced by what the flow last said of it.
  const onHooks = (hooks: TeamHooks) => setSheet((current) => ({ ...current, hooks }))

  useEffect(() => {
    let live = true
    void askShareService().then((asked) => {
      if (!live) return
      if (!asked.ok) {
        setSheet((sheet) => ({ ...sheet, check: 'no-answer', trouble: whyNot(asked.reason, 'link') }))
        return
      }
      const had = shareOf(diagram.current)
      const now = useDiagrams.getState().toShare()
      // A team link this browser published from this diagram is the sheet's own; a link it only opened is a copy, and stays out of it.
      const home = originOf(diagram.current)
      const own = home !== null ? teamLinkRecordOf(home.share) : null
      // The title and lifetime stand where the last publish left them, so a reopened sheet sends them again.
      const again = restoredTeamState(own)
      setTeamTitle(again.title)
      setTeamDays(again.days)
      const restored: TeamPublish | null =
        home && own
          ? { url: linkTo(window.location.href, { id: home.share, key: null }), until: own.publishedAt, version: own.version, publishing: false, conflict: false, note: '', summary: null }
          : null
      if (restored && home) {
        teamId.current = home.share
        setMode('team')
      }
      setSheet({
        check: asked.value.turnstile ?? 'none',
        link: had ? { url: linkTo(window.location.href, had), until: had.expiresAt, changed: had.of !== now.of } : null,
        tooLarge: now.size > asked.value.maxBytes,
        doing: 'nothing',
        ready: asked.value.turnstile === null,
        trouble: null,
        copying: 'idle',
        stopping: false,
        canTeam: firebaseAuth().available,
        teamReady: Boolean(firebaseAuth().current()?.hd),
        mode: restored && home ? 'team' : 'link',
        teamTitle: again.title,
        teamDays: again.days,
        team: restored ?? undefined,
        // The channels block comes up beside the link, before anything is heard back: the field takes typing from
        // the first moment, and the fetch that follows only fills the list or says why it could not.
        hooks: restored ? emptyHooks() : undefined,
      })
      // A copy of someone else's link says where it came from, with the Watch under it. Whether this person watches
      // is learned once, from the watching list, so it starts where they left it.
      if (home && !own && firebaseAuth().available) {
        setSheet((sheet) => ({ ...sheet, copy: { share: home.share, url: linkTo(window.location.href, { id: home.share, key: null }), watching: false, trouble: null } }))
        void (async () => {
          const token = await firebaseAuth().idToken()
          if (!token || !live) return
          const heard = await listWatching(token)
          if (!live) return
          const mine = heard.ok ? heard.value.some((one) => one.id === home.share) : false
          setSheet((sheet) => (sheet.copy?.share === home.share ? { ...sheet, copy: { ...sheet.copy, watching: mine } } : sheet))
        })()
      }
      // The owner's channels are brought once, where the owner's block is shown. A teammate's copy shows none, and
      // with no sign-in nothing is asked of the service.
      if (restored && home && firebaseAuth().available) {
        void loadTeamHooks(home.share, (hooks) => {
          if (live) onHooks(hooks)
        })
      }
    })
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (sheet.copying !== 'copied') return
    const timer = setTimeout(() => setSheet((sheet) => ({ ...sheet, copying: 'idle' })), COPIED_FOR)
    return () => clearTimeout(timer)
  }, [sheet.copying])

  // The person may sign in from My links while this sheet is open: team links follow, the moment the sign-in is known.
  useEffect(
    () =>
      firebaseAuth().whenChanged((who) => {
        setSheet((sheet) => withAuth(sheet, who, firebaseAuth().available))
      }),
    [],
  )

  const onProof = useCallback((proof: string | null) => setProof(proof), [])

  const make = async () => {
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    const made = await useDiagrams.getState().share(proof, window.location.href)
    // The proof was good for that ask. The check asks again wherever it is still on show.
    setProof(null)
    setAsks((asks) => asks + 1)
    setSheet((sheet) =>
      made.ok
        ? {
            ...sheet,
            doing: 'nothing',
            link: { url: made.link, until: made.expiresAt, changed: false },
            // Without a note of it, this is the only time the link can be seen.
            trouble: made.remembered ? null : 'This browser could not keep a note of the link, so it cannot show it again. Copy it now.',
          }
        : { ...sheet, doing: 'nothing', trouble: whyNot(made.reason, 'link') },
    )
  }

  const stop = () =>
    stopActiveShare({ mode, diagramId: diagram.current, teamId: teamId.current }, setSheet, () => {
      teamId.current = null
    })

  const copy = async () => {
    const url = activeUrlOf({ mode, link: sheet.link, team: sheet.team })
    if (!url) return
    const ok = await copyText(url)
    setSheet((sheet) => ({ ...sheet, copying: ok ? 'copied' : 'refused' }))
  }

  if (empty) {
    return (
      <Dialog title="Share a link" onClose={close}>
        <p className="panel-hint">There is nothing to share yet. Add a block first.</p>
        <div className="dialog__actions">
          <span className="dialog__spacer" />
          <button type="button" className="button" onClick={close}>
            Close
          </button>
        </div>
      </Dialog>
    )
  }

  const makeTeam = async (what: { title: string; days: 30 | 90 | 365 }) => {
    const token = await firebaseAuth().idToken(true)
    if (!token) {
      setSheet((sheet) => ({ ...sheet, trouble: 'Sign in with a Google Workspace account to make a team link.' }))
      return
    }
    setSheet((sheet) => ({ ...sheet, doing: 'sending', trouble: null }))
    // The same packing as an anonymous link: the open diagram and every diagram its blocks open.
    const teamJson = useDiagrams.getState().toTeamJson()
    const id = newShareId()
    // A first make has seen no version, so it names none, and carries no note yet.
    const made = await sendTeamShare(id, { title: what.title, days: what.days, diagram: JSON.parse(teamJson), note: '', summary: '', lastSeen: null }, token)
    if (made.ok) {
      // This browser's own team link: remembered with what went out, so the next change publishes as an update on it.
      const version = made.value.version ?? 1
      setTeamLinkRecord(id, { version, note: '', summary: '', diagramJson: teamJson, publishedAt: made.value.publishedAt ?? new Date().toISOString(), title: what.title, days: what.days })
      setOrigin(useDiagrams.getState().id, { share: id, version })
      teamId.current = id
      const own: TeamPublish = {
        url: linkTo(window.location.href, { id, key: null }),
        until: made.value.expiresAt,
        version,
        publishing: false,
        conflict: false,
        note: '',
        summary: null,
      }
      setSheet((sheet) => madeTeamSheet(sheet, own))
      // The channels block shows with the link: what channels it has is heard now, once.
      void loadTeamHooks(id, onHooks)
      return
    }
    setSheet((sheet) => ({
      ...sheet,
      doing: 'nothing',
      trouble: made.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : whyNot(made.reason, 'link'),
    }))
  }

  // The flow says each step as it happens, and the sheet follows: trouble is replaced only where the flow says one.
  const onTeam = (next: TeamPublish, trouble?: string | null) => {
    setSheet((current) => ({ ...current, team: next, ...(trouble === undefined ? {} : { trouble }) }))
  }

  const publish = (note: string) => {
    if (!sheet.team || teamId.current === null) return
    void publishTeamUpdate(
      { id: teamId.current, diagramId: useDiagrams.getState().id, title: teamTitle || 'Team link', days: teamDays, note, team: sheet.team },
      onTeam,
    )
  }

  const reloadLatest = () => {
    if (!sheet.team || teamId.current === null) return
    void reloadLatestTeam({ id: teamId.current, team: sheet.team }, onTeam)
  }

  // The Watch under a copy's link: the label turns at once, the ask of the service follows, and where it is
  // refused, the label turns back and the reason is said where the row is.
  const toggleCopyWatch = () => {
    const copy = sheet.copy
    if (!copy) return
    const next = !copy.watching
    setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: next, trouble: null } } : sheet))
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token) {
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: 'Sign in to watch this team link.' } } : sheet))
        return
      }
      const back = next ? await watchTeam(copy.share, token) : await unwatchTeam(copy.share, token)
      if (!back.ok) {
        setSheet((sheet) => (sheet.copy ? { ...sheet, copy: { ...sheet.copy, watching: !next, trouble: whyNot(back.reason, 'open') } } : sheet))
      }
    })()
  }

  const actions: ShareActions = {
    make: () => void (mode === 'team' ? makeTeam({ title: teamTitle || 'Team link', days: teamDays }) : make()),
    makeTeam: (what) => void makeTeam(what),
    setMode: (next) => {
      setMode(next)
      setSheet((current) => ({ ...current, mode: next, stopping: false, copying: 'idle', trouble: null }))
    },
    setTeamTitle: (title) => setTeamTitle(title),
    setTeamDays: (days) => setTeamDays(days),
    setTeamNote: (note) =>
      setSheet((current) => (current.team ? { ...current, team: { ...current.team, note } } : current)),
    publishTeam: publish,
    reloadLatest,
    toggleCopyWatch: () => toggleCopyWatch(),
    setHookUrl: (url) => setSheet((current) => (current.hooks ? { ...current, hooks: { ...current.hooks, url } } : current)),
    addHook: () => {
      if (sheet.hooks && teamId.current !== null) void addChannel({ id: teamId.current, hooks: sheet.hooks }, onHooks)
    },
    removeHook: (n) => {
      if (sheet.hooks && teamId.current !== null) void removeChannel({ id: teamId.current, n, hooks: sheet.hooks }, onHooks)
    },
    testHook: (n) => {
      if (sheet.hooks && teamId.current !== null) void testChannel({ id: teamId.current, n, hooks: sheet.hooks }, onHooks)
    },
    copy: () => void copy(),
    askToStop: () => setSheet((sheet) => ({ ...sheet, stopping: true, trouble: null })),
    keep: () => setSheet((sheet) => ({ ...sheet, stopping: false })),
    stop: () => void stop(),
    download: () => useDiagrams.getState().saveAs(),
    close,
  }

  return (
    <ShareSheet
      sheet={{ ...sheet, mode, teamTitle, teamDays, ready: sheet.check !== 'asking' && (asksPerson(sheet.check) ? proof !== null : true) }}
      actions={actions}
    >
      {asksPerson(sheet.check) && <PersonCheck site={sheet.check} onProof={onProof} askAgain={asks} />}
    </ShareSheet>
  )
}

/** Cloudflare's check that a person is here, drawn where the share service asks for it. */
function PersonCheck({ site, onProof, askAgain }: { site: string; onProof: (proof: string | null) => void; askAgain: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const loaded = useRef<CheckApi | null>(null)
  const widget = useRef<string | null>(null)
  const [couldNotLoad, setCouldNotLoad] = useState(false)

  useEffect(() => {
    const at = holder.current
    if (!at) return
    let live = true
    const theme = resolvedTheme(useUi.getState().theme, systemPrefersDark()) === 'dark' ? 'dark' : 'light'
    void personCheck()
      .then((check) => {
        if (!live) return
        loaded.current = check
        // With nothing to show for a while, or when the check itself goes wrong, there is no proof to send.
        widget.current = check.render(at, { sitekey: site, theme, callback: onProof, 'expired-callback': () => onProof(null), 'error-callback': () => onProof(null) })
      })
      .catch(() => {
        if (live) setCouldNotLoad(true)
      })
    return () => {
      live = false
      if (loaded.current && widget.current !== null) loaded.current.remove(widget.current)
    }
  }, [site, onProof])

  // A proof was used: the check is made again, and says so when there is another.
  useEffect(() => {
    if (askAgain > 0 && loaded.current && widget.current !== null) loaded.current.reset(widget.current)
  }, [askAgain])

  return couldNotLoad ? (
    <p className="share__note is-warning" role="status">
      The check that a person is here could not be loaded. Check the connection, then close this sheet and open it again.
    </p>
  ) : (
    <div className="share__check" ref={holder} />
  )
}
