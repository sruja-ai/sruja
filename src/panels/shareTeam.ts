/*
 * The team side of the share sheet, apart from what the sheet draws: publishing a new version of the
 * owner's link, bringing the sheet back onto the latest published version, and the channels a publish
 * is told on. Each ask of the service returns its outcome; the sheet turns outcomes into state, so a
 * slow answer can never stand over a newer one (the form numbers its asks and follows the last).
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

/** How long the Copy button says it has copied. */
export const COPIED_FOR = 2000

const SIGN_IN_FIRST = 'Sign in with a Google Workspace account to make a team link.'
const SIGN_IN_TOO_OLD = 'Your sign-in is too old for a team link. Sign in again, then try once more.'
/** Said where the address pasted for a channel is not one the service may send to: the channel's own incoming webhook url is what is wanted there. */
const NOT_A_WEBHOOKS = 'That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.'
/** Said where this browser's record of its last publish cannot be read: nothing goes out blind, and the latest, fetched anew, takes its place. */
const RECORD_UNREADABLE = 'What this browser kept of the last publish could not be read. Reload the latest, then publish again.'
/** Said where the reload brought the latest back: it opens beside this drawing, and choosing what to keep is left to the person. */
const THE_LATEST_BESIDE = 'The latest opens beside this one; bring over what you want to keep.'

/** Whether the service asks for the proof of a person before it keeps a share. */
export const asksPerson = (check: Sheet['check']): check is string => check !== 'asking' && check !== 'none' && check !== 'no-answer'

/** The owner's channels block as it stands before anything is heard back: an empty list, an empty field, nothing said. */
export const emptyHooks = (): TeamHooks => ({ list: [], adding: false, url: '', trouble: null })

/**
 * What the sheet knows of the sign-in, brought up to date with who is in now. A Workspace account (it has an `hd`)
 * unlocks team links; a personal one, or no one, does not. A sign-in whose confirm left the Workspace untrusted is
 * said differently under the choice: not as if the account were personal.
 */
export function withAuth(sheet: Sheet, who: Pick<SignedIn, 'hd' | 'sessionFailed'> | null, available: boolean): Sheet {
  return { ...sheet, canTeam: available, teamReady: Boolean(who?.hd), workspaceUnsure: who?.sessionFailed === true && !who.hd }
}

/** The drawing a team link carries as its own: the model alone where the link holds one, the first of them where it holds several. */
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

/** What a publish names: the link, the drawing it belongs to, and what the person said about this version. */
export type PublishInput = { id: string; diagramId: string; title: string; days: 30 | 90 | 365; note: string; team: TeamPublish }

/**
 * How a publish is followed as it goes along: the fields of the team link that changed at each step, and why an ask
 * came to nothing, where it did. The fields it does not name keep what the sheet shows, so typing that lands while a
 * publish is on its way is not wound back by the answer.
 */
export type TeamReport = (change: Partial<TeamPublish>, trouble?: string | null) => void

/**
 * Publishes the next version of the sheet's own team link. The summary the watchers will be told is worked out first,
 * from the version this browser last published (fetched again where its record is gone, or the sheet knows of a
 * newer one), and put on the sheet before the send. The send names that version, so a publish beaten by a newer one
 * comes back as such and the latest stays on offer; a publish that went out is remembered with the version and note
 * it carried, so the next one stands on it.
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

/** What a publish tells the watchers, worked out from the drawing as it went out and the drawing as it stands. */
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

/** Where a version opens: the diagram and block it changed first, where the change is one to see there. */
function landingOf(diff: PublishDiff, parsedTeam: unknown, diagramId: string): Landing | undefined {
  const structural = diff.block !== null || diff.removed
  if (!structural) return undefined
  return { diagram: mainDiagramIdOf(parsedTeam, diagramId), ...(diff.block !== null ? { block: diff.block } : {}) }
}

/**
 * Brings the sheet back onto the latest published version, where a publish was beaten by one: the link is fetched
 * again with the version it has come to, the record this browser stands on moves to it, and the fetched latest is
 * opened beside the drawing on the canvas — which is still the older one, and a next publish said from it alone
 * would quietly undo the publish that got there first. What to keep over is the person's to choose. A fetch that
 * comes to nothing leaves the conflict standing, so the way back is offered again.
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

/** What one ask about the channels came back as: what to add to the block, or why it came to nothing. */
export type HooksOutcome =
  | { ok: true; hook?: TeamHook; list?: TeamHook[] }
  | { ok: false; trouble: string }

/** How the channels block is left by each kind of answer: the list replaced, a channel joined, or only what went wrong said. */
export type HooksSettle = (now: TeamHooks, outcome: HooksOutcome) => TeamHooks

/** A fresh list from the service, the field emptied either way: the block as a first look at it stands. */
export const settleFetched: HooksSettle = (now, outcome) =>
  outcome.ok
    ? { list: outcome.list ?? now.list, adding: false, url: '', trouble: null }
    : { list: [], adding: false, url: '', trouble: outcome.trouble }

/** The channel joins the list the block holds now, and the field is emptied; where it came to nothing, what was pasted stays. */
export const settleAdded: HooksSettle = (now, outcome) => {
  if (!outcome.ok) return { ...now, adding: false, trouble: outcome.trouble }
  return outcome.hook ? { list: [...now.list, outcome.hook], adding: false, url: '', trouble: null } : now
}

/** Only what went wrong is said, and an add on its way is let go: a newer answer holds the block now. */
export const settleTested: HooksSettle = (now, outcome) => ({ ...now, adding: false, trouble: outcome.ok ? null : outcome.trouble })

/** The list comes back as the service keeps it now; where it came to nothing, the block stands and the reason is said. */
export const settleRemoved: HooksSettle = (now, outcome) => ({
  ...now,
  adding: false,
  ...(outcome.ok ? { ...(outcome.list ? { list: outcome.list } : {}), trouble: null } : { trouble: outcome.trouble }),
})

/**
 * Brings the channels the owner's team link is told on. Asked once, where the owner's block is shown; without a
 * sign-in nothing can be asked of the service, and that is said in the outcome.
 */
export async function loadTeamHooks(id: string): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const fetched = await listTeamHooks(id, token)
  return fetched.ok ? { ok: true, list: fetched.value } : { ok: false, trouble: shareRefusalReason(fetched.reason, 'publish') }
}

/** Tells the team link on one more channel, the webhook url taken from the field. On ok the channel joins the list and the field is cleared. */
export async function addChannel(id: string, url: string): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const added = await addTeamHook(id, url, token)
  if (added.ok) return { ok: true, hook: added.value }
  return { ok: false, trouble: added.reason === 'word' ? NOT_A_WEBHOOKS : shareRefusalReason(added.reason, 'publish') }
}

/** Sends the test message to one channel, so its url can be tried without a publish. */
export async function testChannel(id: string, n: number): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const sent = await testTeamHook(id, n, token)
  return sent.ok ? { ok: true } : { ok: false, trouble: shareRefusalReason(sent.reason, 'publish') }
}

/** Takes one channel away, and brings the list back to what the service keeps now. */
export async function removeChannel(id: string, n: number): Promise<HooksOutcome> {
  const token = await firebaseAuth().idToken()
  if (!token) return { ok: false, trouble: SIGN_IN_FIRST }
  const gone = await removeTeamHook(id, n, token)
  if (!gone.ok) return { ok: false, trouble: shareRefusalReason(gone.reason, 'publish') }
  const fetched = await listTeamHooks(id, token)
  return fetched.ok ? { ok: true, list: fetched.value } : { ok: false, trouble: shareRefusalReason(fetched.reason, 'publish') }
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

/** Whether the person watching the link a copy came from: learned once from the watching list, so it starts where they left it. */
export async function watchingOf(shareId: string): Promise<boolean> {
  const token = await firebaseAuth().idToken()
  if (!token) return false
  const watched = await listWatching(token)
  return watched.ok ? watched.value.some((one) => one.id === shareId) : false
}
