/*
 * The service calls behind the team side of the share sheet: publishing a new version of the owner's
 * link, reloading the latest published version, and the channels a publish notifies. Each call returns
 * an outcome; ShareForm turns outcomes into sheet state, so a late answer can never overwrite a newer
 * ask (the form numbers its asks and follows the last one).
 */

import { compareDesigns, diffDesigns, landingBlockOf, otherPacksOf, summarizeChanges } from '../io/compare.ts'
import type { Landing } from '../io/compare.ts'
import { addTeamHook, endTeamShare, fetchTeamHead, fetchTeamShare, fetchTeamVersion, listTeamHooks, listWatching, removeTeamHook, sendTeamShare, testTeamHook, shareRefusalReason } from '../io/share.ts'
import type { TeamHook } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { isBag as isRecord } from '../model/guards.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { setOrigin, forgetOrigin, setTeamLinkRecord, teamLinkRecordOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { ShareSheet as Sheet, TeamPublish, TeamHooks } from './share.ts'

/** How long the Copy button shows "Copied" before returning to "Copy link". */
export const COPIED_FOR = 2000

const SIGN_IN_FIRST = 'Sign in with a Google Workspace account to make a team link.'
const SIGN_IN_TOO_OLD = 'Your sign-in is too old for a team link. Sign in again, then try once more.'
/** Error message for a pasted address that is not a webhook URL the service may post to. */
const NOT_A_WEBHOOKS = 'That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.'
/** Error message when the browser's record of the last publish is unreadable; the latest version must be reloaded before publishing again. */
const RECORD_UNREADABLE = 'What this browser kept of the last publish could not be read. Reload the latest, then publish again.'
/** Confirmation after the latest version opened beside this diagram; merging the two is up to the person. */
const THE_LATEST_BESIDE = 'The latest opens beside this one; bring over what you want to keep.'

/** Whether the share service requires a proof-of-person check before keeping a share. */
export const asksPerson = (check: Sheet['check']): check is string => check !== 'asking' && check !== 'none' && check !== 'no-answer'

/** The channels block before the service answers: no channels, an empty URL field, no error. */
export const emptyHooks = (): TeamHooks => ({ list: [], adding: false, url: '', trouble: null })

/**
 * What the sheet knows of the sign-in, brought up to date with who is in now. A Workspace account (it has an `hd`)
 * unlocks team links; a personal one, or no one, does not. A sign-in whose confirm left the Workspace untrusted is
 * said differently under the choice: not as if the account were personal.
 */
export function withAuth(sheet: Sheet, who: Pick<SignedIn, 'hd' | 'sessionFailed'> | null, available: boolean): Sheet {
  return { ...sheet, canTeam: available, teamReady: Boolean(who?.hd), workspaceUnsure: who?.sessionFailed === true && !who.hd }
}

/** The model a team link carries: the model itself for a single-diagram link, the first diagram's model for a bundle. */
function mainModelOf(parsed: unknown): Model {
  if (isRecord(parsed) && Array.isArray(parsed.nodes)) return parsed as Model
  const diagrams = isRecord(parsed) ? parsed.diagrams : undefined
  const first = Array.isArray(diagrams) && isRecord(diagrams[0]) && isRecord(diagrams[0].model) ? diagrams[0].model : null
  return (first ?? emptyModel()) as Model
}

function mainDiagramIdOf(parsed: unknown, fallback: string): string {
  const diagrams = isRecord(parsed) ? parsed.diagrams : undefined
  return Array.isArray(diagrams) && isRecord(diagrams[0]) && typeof diagrams[0].id === 'string' && diagrams[0].id !== '' ? diagrams[0].id : fallback
}

/** The input to a publish: the team link, the diagram it belongs to, and the title, lifetime and note for this version. */
export type PublishInput = { id: string; diagramId: string; title: string; days: 30 | 90 | 365; note: string; team: TeamPublish }

/**
 * How a publish is followed as it goes along: the fields of the team link that changed at each step, and why an ask
 * came to nothing, where it did. The fields it does not name keep what the sheet shows, so typing that lands while a
 * publish is on its way is not wound back by the answer.
 */
export type TeamReport = (change: Partial<TeamPublish>, trouble?: string | null) => void

/**
 * Publishes the next version of the team link. Works out the watcher summary from the version this browser last
 * published (re-fetching it when the local record is gone or the sheet knows a newer one) and reports it before the
 * send. The send names that base version, so a publish beaten by a newer one comes back as a conflict and the latest
 * stays on offer; a successful publish is recorded with its version and note, so the next one stands on it.
 * Reports progress through `report`; throws nothing — every rejected or refused path reports an error message.
 */
export async function publishTeamUpdate(input: PublishInput, report: TeamReport, storage: StorageLike = pageStorage()): Promise<void> {
  const { id, diagramId, title, days, note } = input
  report({ publishing: true, conflict: false, summary: null })
  try {
    const token = await firebaseAuth().idToken()
    if (!token) {
      report({ publishing: false }, SIGN_IN_FIRST)
      return
    }
    let record = teamLinkRecordOf(id, storage)
    const prior = record
    if (record === null || (input.team.version !== null && input.team.version > record.version)) {
      let at = input.team.version ?? record?.version ?? null
      if (at === null) {
        const head = await fetchTeamHead(id, token)
        if (head.ok) at = head.value.version
      }
      if (at !== null) {
        const was = await fetchTeamVersion(id, at, token)
        if (was.ok) {
          // A version's own answer carries no title or lifetime, so the record keeps what this browser knew, or what this sheet would send.
          record = { version: at, note: was.value.note, summary: was.value.summary, diagramJson: JSON.stringify(was.value.diagram), publishedAt: was.value.publishedAt, title: prior?.title ?? title, days: prior?.days ?? days }
          setTeamLinkRecord(id, record, storage)
        }
      }
    }
    // A link this sheet knows a version of is published on that version, never blind: where no base can be read for it, nothing goes out.
    if (record === null && input.team.version !== null) {
      report({ publishing: false }, RECORD_UNREADABLE)
      return
    }

    // The change is said from the drawing as it went out to the drawing as it stands, both read as the team link reads.
    const teamJson = useDiagrams.getState().toTeamJson()
    const parsedTeam = JSON.parse(teamJson) as unknown
    const after = mainModelOf(parsedTeam)
    const base = record === null ? after : mainModelOf(JSON.parse(record.diagramJson))
    const diff = await summarizeAgainst(base, after)
    const landing = landingOf(diff, parsedTeam, diagramId)
    // What the watchers will be told stands on the sheet before the send goes out.
    report({ summary: diff.summary })

    const sent = await sendTeamShare(
      id,
      {
        title,
        days,
        diagram: parsedTeam,
        note,
        summary: diff.summary,
        lastSeen: record?.version ?? null,
        ...(landing !== undefined ? { landing } : {}),
      },
      token,
    )
    if (sent.ok) {
      const version = sent.value.version ?? (record?.version ?? 0) + 1
      // The record keeps the title and lifetime this publish went out under, so the sheet that opens next sends them again.
      setTeamLinkRecord(
        id,
        {
          version,
          note,
          summary: diff.summary,
          ...(landing !== undefined ? { landing } : {}),
          diagramJson: teamJson,
          publishedAt: sent.value.publishedAt ?? new Date().toISOString(),
          title,
          days,
        },
        storage,
      )
      setOrigin(diagramId, { share: id, version }, storage)
      // The trouble said of an earlier try is cleared with the success, so a stale reason never outlives it.
      report({ until: sent.value.expiresAt, version, publishing: false, conflict: false, note, summary: diff.summary }, null)
      return
    }
    if (sent.reason === 'version') {
      // Beaten by a newer publish: the sheet says so, and the latest stays on offer below.
      report({ publishing: false, conflict: true, summary: diff.summary })
      return
    }
    report({ publishing: false, summary: diff.summary }, sent.reason === 'word' ? SIGN_IN_TOO_OLD : shareRefusalReason(sent.reason, 'publish'))
  } catch {
    // Nothing leaves the sheet hanging busy, whatever went wrong on the way: the publish is stood down, and the way back is said.
    report({ publishing: false, conflict: false, summary: null }, RECORD_UNREADABLE)
  }
}

/** The watcher-facing summary of one publish: the change list, and where it first changed. */
type PublishDiff = { summary: string; block: string | null; removed: boolean }

async function summarizeAgainst(base: Model, after: Model): Promise<PublishDiff> {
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
  const changes = diffDesigns(base, after)
  const summary = summarizeChanges(changes, compareDesigns(base, after, packs, packs), names).join('\n')
  const block = landingBlockOf(changes)
  return { summary, block, removed: changes.blocksRemoved.length > 0 || changes.connectionsRemoved.length > 0 }
}

/** The landing a structural change points at: the diagram and block it changed first, or none for a cosmetic one. */
function landingOf(diff: PublishDiff, parsedTeam: unknown, diagramId: string): Landing | undefined {
  const structural = diff.block !== null || diff.removed
  if (!structural) return undefined
  return { diagram: mainDiagramIdOf(parsedTeam, diagramId), ...(diff.block !== null ? { block: diff.block } : {}) }
}

/**
 * Loads the latest published version after a publish was beaten by one: fetches it, moves this browser's record onto
 * it, and opens it beside the still-open older drawing (publishing from the older one alone would undo the publish
 * that got there first). Reports the result through `report`. A fetch that comes to nothing leaves the conflict standing so the
 * reload can be offered again.
 */
export async function reloadLatestTeam(link: { id: string; team: TeamPublish }, report: TeamReport, storage: StorageLike = pageStorage()): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    report({ publishing: false }, SIGN_IN_FIRST)
    return
  }
  const fetched = await fetchTeamShare(link.id, token)
  if (!fetched.ok) {
    report({}, shareRefusalReason(fetched.reason, 'open'))
    return
  }
  const record = teamLinkRecordOf(link.id, storage)
  const version = fetched.value.version ?? record?.version ?? link.team.version ?? null
  if (version !== null) {
    setTeamLinkRecord(
      link.id,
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
  const opened = version !== null ? await useDiagrams.getState().openTeamVersion(link.id, version, JSON.stringify(fetched.value.diagram)) : false
  report({ until: fetched.value.expiresAt, ...(version !== null ? { version } : {}), conflict: false, summary: null }, opened ? THE_LATEST_BESIDE : undefined)
}

/** The result of one channels call: the affected channel or the refreshed list, or the error message. */
export type HooksOutcome =
  | { ok: true; hook?: TeamHook; list?: TeamHook[] }
  | { ok: false; trouble: string }

/** How one outcome settles into the current channels block. */
export type HooksSettle = (now: TeamHooks, outcome: HooksOutcome) => TeamHooks

/** Settles a fetch: the fetched list replaces the block's, and the URL field is emptied either way. */
export const settleFetched: HooksSettle = (now, outcome) =>
  outcome.ok
    ? { list: outcome.list ?? now.list, adding: false, url: '', trouble: null }
    : { list: [], adding: false, url: '', trouble: outcome.trouble }

/** Settles an add: the channel joins the current list and the field is cleared; when refused, the pasted URL stays. */
export const settleAdded: HooksSettle = (now, outcome) => {
  if (!outcome.ok) return { ...now, adding: false, trouble: outcome.trouble }
  return outcome.hook ? { list: [...now.list, outcome.hook], adding: false, url: '', trouble: null } : now
}

/** Settles a test: only the error changes, and an in-flight add is released (a newer answer owns the block now). */
export const settleTested: HooksSettle = (now, outcome) => ({ ...now, adding: false, trouble: outcome.ok ? null : outcome.trouble })

/** Settles a remove: the list becomes what the service keeps now; when refused, the block stands and the error is shown. */
export const settleRemoved: HooksSettle = (now, outcome) => ({
  ...now,
  adding: false,
  ...(outcome.ok ? { ...(outcome.list ? { list: outcome.list } : {}), trouble: null } : { trouble: outcome.trouble }),
})

/** Fetches the channels a team link notifies. Returns the sign-in message without a token, or the service's refusal. */
export async function loadTeamHooks(id: string): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const fetched = await listTeamHooks(id, token)
  return fetched.ok ? { ok: true, list: fetched.value } : { ok: false, trouble: shareRefusalReason(fetched.reason, 'publish') }
}

/** Adds a channel webhook to a team link. Returns the URL-format message for a rejected address, or the service's refusal. */
export async function addChannel(id: string, url: string): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const added = await addTeamHook(id, url, token)
  if (added.ok) return { ok: true, hook: added.value }
  return { ok: false, trouble: added.reason === 'word' ? NOT_A_WEBHOOKS : shareRefusalReason(added.reason, 'publish') }
}

/** Posts the test message to one channel so its URL can be tried without publishing. */
export async function testChannel(id: string, n: number): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const sent = await testTeamHook(id, n, token)
  return sent.ok ? { ok: true } : { ok: false, trouble: shareRefusalReason(sent.reason, 'publish') }
}

/** Removes one channel, then returns the refreshed list as the service keeps it. */
export async function removeChannel(id: string, n: number): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const gone = await removeTeamHook(id, n, token)
  if (!gone.ok) return { ok: false, trouble: shareRefusalReason(gone.reason, 'publish') }
  const fetched = await listTeamHooks(id, token)
  return fetched.ok ? { ok: true, list: fetched.value } : { ok: false, trouble: shareRefusalReason(fetched.reason, 'publish') }
}

/** Returns the URL of the active mode's link (team or public), or null when that mode has none yet. */
export function activeUrlOf(sheet: Pick<Sheet, 'mode' | 'link' | 'team'>): string | null {
  return sheet.mode === 'team' ? (sheet.team?.url ?? null) : (sheet.link?.url ?? null)
}

/** Returns the sheet after a first team link is made: the link in, the channels block fresh, any public link untouched. */
export function madeTeamSheet(sheet: Sheet, own: TeamPublish): Sheet {
  return { ...sheet, doing: 'nothing', team: own, hooks: emptyHooks(), trouble: null }
}

/** Ends the active mode's link (team or public), leaving the other mode's link untouched. Reports each step through `apply`. */
export async function stopActiveShare(
  link: { mode: 'link' | 'team'; diagramId: string; teamId: string | null },
  apply: (update: (sheet: Sheet) => Sheet) => void,
  onTeamStopped?: () => void,
  storage: StorageLike = pageStorage(),
): Promise<void> {
  if (link.mode === 'team') {
    if (!link.teamId) return
    apply((sheet) => ({ ...sheet, doing: 'ending', stopping: false, trouble: null }))
    const token = await firebaseAuth().idToken()
    if (!token) {
      apply((sheet) => ({ ...sheet, doing: 'nothing', trouble: SIGN_IN_FIRST }))
      return
    }
    const ended = await endTeamShare(link.teamId, token)
    if (!ended.ok) {
      apply((sheet) => ({
        ...sheet,
        doing: 'nothing',
        trouble: ended.reason === 'word' ? SIGN_IN_TOO_OLD : shareRefusalReason(ended.reason, 'stop'),
      }))
      return
    }
    forgetOrigin(link.diagramId, storage)
    onTeamStopped?.()
    apply((sheet) => ({ ...sheet, doing: 'nothing', team: undefined, hooks: undefined, copying: 'idle' }))
    return
  }
  apply((sheet) => ({ ...sheet, doing: 'ending', stopping: false, trouble: null }))
  const ended = await useDiagrams.getState().stopSharing()
  apply((sheet) =>
    ended.ok ? { ...sheet, doing: 'nothing', link: null, copying: 'idle' } : { ...sheet, doing: 'nothing', trouble: shareRefusalReason(ended.reason, 'stop') },
  )
}

/** Returns whether the signed-in person watches this team link; false without a sign-in or when the list cannot be read. */
export async function watchingOf(shareId: string): Promise<boolean> {
  const token = await firebaseAuth().idToken()
  if (!token) return false
  const watched = await listWatching(token)
  return watched.ok ? watched.value.some((one) => one.id === shareId) : false
}
