/*
 * What the share sheets ask of the service, kept apart from what they draw: the publish of the next
 * version, the bringing back of the latest, the channels, and the stopping. Each is told how to say
 * what became of it, the way the sheets hear of everything (`TeamSaid`, `HooksSaid`), so the part
 * that draws has no service in it and the part that asks has no sheet in it.
 */

import { compareDesigns, diffDesigns, landingBlockOf, publishedTextOf, summarizeChanges } from '../io/compare.ts'
import { otherPacksOf } from '../packs/appRegistry.ts'
import type { DesignComparison, Landing, PublishedEntry } from '../io/compare.ts'
import { addTeamHook, endTeamShare, fetchTeamHead, fetchTeamShare, fetchTeamVersion, listTeamHooks, removeTeamHook, sendTeamShare, testTeamHook, shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import { isRecord } from '../model/guards.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { setOrigin, forgetOrigin, setTeamLinkRecord, teamLinkRecordOf } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import type { ShareSheet as Sheet, TeamHooks, TeamPublish } from './share.ts'

/** How long the Copy button says it has copied. */
export const COPIED_FOR = 2000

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
export const asksPerson = (check: Sheet['check']): check is string => check !== 'asking' && check !== 'none' && check !== 'no-answer'

/** What is said where an ask of the service wants a sign-in it did not get. */
const SIGN_IN_FIRST = 'Sign in with a Google Workspace account to make a team link.'

/** What is said where the address pasted for a channel is not one the service may send to: the channel's own incoming webhook url is what is wanted there. */
const NOT_A_WEBHOOKS = 'That is not a webhooks address Sruja may send to. Use the channel\'s own incoming webhook URL.'

/** The owner's channels block as it stands before anything is heard back: an empty list, an empty field, nothing said. */
export const emptyHooks = (): TeamHooks => ({ list: [], adding: false, url: '', trouble: null })

/** What is said where what this browser kept of its last publish cannot be read: nothing goes out blind, and the latest, fetched anew, takes its place. */
const RECORD_UNREADABLE = 'What this browser kept of the last publish could not be read. Reload the latest, then publish again.'

/** What is said where the reload brought the latest back: it opens beside this drawing, and choosing what to keep is left to the person. */
const THE_LATEST_BESIDE = 'The latest opens beside this one; bring over what you want to keep.'

/** The drawings a link bundle carries, read without being trusted: each one's id, name, place and drawing, the model alone standing for the whole where the record holds one. */
const bundleDiagramsOf = (parsed: unknown, fallbackId: string): PublishedEntry[] => {
  if (isRecord(parsed) && Array.isArray(parsed.nodes)) return [{ id: fallbackId, model: parsed }]
  const diagrams = isRecord(parsed) ? parsed.diagrams : undefined
  return Array.isArray(diagrams) ? (diagrams as PublishedEntry[]).filter((one) => isRecord(one)) : []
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
  what: { id: string; diagramId: string; title: string; days: 30 | 90 | 365; note: string; team: TeamPublish; includeEvidence?: boolean },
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

    // The change is said from what went out to what stands, as the team link carries them: every
    // drawing of the link, not the first alone — a change inside a drawing beneath is a change the
    // team is told of. The first drawing is said as it always was; the ones beneath are named, and
    // the questions are asked of the first, as the sheet has always asked them.
    const teamJson = useDiagrams.getState().toTeamJson(what.includeEvidence ?? false)
    const parsedTeam = JSON.parse(teamJson) as unknown
    const outgoing = bundleDiagramsOf(parsedTeam, what.diagramId)
    const published = record === null ? outgoing : bundleDiagramsOf(JSON.parse(record.diagramJson), what.diagramId)
    const packs = await otherPacksOf((outgoing[0]?.model ?? emptyModel()) as Model)
    // A connection that went, or one whose ends moved, is named from the drawing it stands in first, then from the
    // one it came from: a block the later version dropped is still a name, never a raw id.
    const named = (drawing: Model) => {
      const blocks = new Map(drawing.nodes.map((node) => [node.id, node.name]))
      const labelled = new Map(drawing.edges.map((edge) => [edge.id, edge.label ?? '']))
      return (id: string) => blocks.get(id) ?? labelled.get(id) ?? ''
    }
    const publishedById = new Map(published.flatMap((one) => (typeof one.id === 'string' ? [[one.id, one] as const] : [])))
    const nothingAsked: DesignComparison = { settled: [], kept: [], added: [] }
    const lines: string[] = []
    let landing: Landing | undefined
    // The record entry the first drawing stood in where no id matched it: one pair, said once.
    const stoodInPositionally = new Set<PublishedEntry>()
    for (const [at, out] of outgoing.entries()) {
      const prefix = at === 0 ? '' : `"${typeof out.name === 'string' && out.name !== '' ? out.name : out.id}": `
      // The first drawing is matched as the old records stood on it — the drawing the link carried first — for a
      // browser that took its drawings in again gives them ids of their own. The ones beneath are matched by id.
      const positional = at === 0 ? published[0] : undefined
      const was = (typeof out.id === 'string' ? publishedById.get(out.id) : undefined) ?? positional
      // A drawing the link never carried is a drawing the team has not got — the first of them
      // included, where the record stood on another drawing. The first publish stands against
      // nothing, so nothing is said there: what went out with it went out whole.
      if (was === undefined) {
        lines.push(`${prefix}+ drawing "${typeof out.name === 'string' && out.name !== '' ? out.name : out.id}"`)
        if (landing === undefined) landing = { diagram: typeof out.id === 'string' ? out.id : what.diagramId }
        continue
      }
      if (positional !== undefined) stoodInPositionally.add(positional)
      // A pair that met only by its place in the link is compared by its content alone: the ids it
      // was given are the browser's own, and say nothing of what went out. And a record that stands
      // on a drawing alone — an older link's answer — carries no name, place or system of its own,
      // so those say nothing there either.
      const unknownOnRecord = was.name === undefined && was.systemId === undefined && was.parent === undefined
      const asContent = (one: PublishedEntry): PublishedEntry => ({
        ...one,
        ...(positional !== undefined || unknownOnRecord ? { id: undefined } : {}),
        ...(unknownOnRecord ? { name: undefined, systemId: undefined, parent: undefined } : {}),
      })
      const same = publishedTextOf(asContent(was)) === publishedTextOf(asContent(out))
      if (same) continue
      const before = (was.model ?? emptyModel()) as Model
      const after = (out.model ?? emptyModel()) as Model
      const inAfter = named(after)
      const inBase = named(before)
      const diff = diffDesigns(before, after)
      const questions = at === 0 ? compareDesigns(before, after, packs, packs) : nothingAsked
      const saidBefore = lines.length
      for (const line of summarizeChanges(diff, questions, (id: string) => inAfter(id) || inBase(id))) lines.push(prefix + line)
      // A change the block words cannot say — a diagram checked, a level moved, a block shifted —
      // is a change all the same, and the drawing is named: the note never stands empty over what
      // went out.
      if (lines.length === saidBefore) lines.push(`${prefix}changed beyond the blocks and connections`)
      const block = landingBlockOf(diff)
      if (landing === undefined && (block !== null || diff.blocksRemoved.length > 0 || diff.connectionsRemoved.length > 0)) {
        landing = { diagram: typeof out.id === 'string' ? out.id : what.diagramId, ...(block ? { block } : {}) }
      }
    }
    for (const was of published) {
      if (typeof was.id !== 'string' || stoodInPositionally.has(was) || outgoing.some((out) => out.id === was.id)) continue
      lines.push(`− drawing "${typeof was.name === 'string' && was.name !== '' ? was.name : was.id}"`)
    }
    const summary = lines.join('\n')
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
          publisherUid: firebaseAuth().current()?.uid,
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
      publishRefusalReason(made.reason, record !== null && record !== undefined),
    )
  } catch {
    // Nothing leaves the sheet hanging busy, whatever went wrong on the way: the publish is stood down, and the way back is said.
    say({ ...what.team, publishing: false, conflict: false, summary: null }, RECORD_UNREADABLE)
  }
}

/** Returns why a publish was refused. An update is refused with `team` when the owner has moved to another Workspace. */
export function publishRefusalReason(reason: Refusal, isUpdate: boolean): string {
  if (reason === 'word') return 'Your sign-in is too old for a team link. Sign in again, then try once more.'
  if (reason === 'team' && isUpdate) return 'This team link belongs to another Workspace. Stop it, then make a new one for this Workspace.'
  return shareRefusalReason(reason, 'publish')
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
    say({ ...what.team }, shareRefusalReason(fetched.reason, 'open'))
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
        publisherUid: record?.publisherUid,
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
      : { list: [], adding: false, url: '', trouble: shareRefusalReason(heard.reason, 'publish') },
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
  say({ ...what.hooks, adding: false, trouble: made.reason === 'word' ? NOT_A_WEBHOOKS : shareRefusalReason(made.reason, 'publish') })
}

/** Sends the test message to one channel, so its url can be tried without a publish. */
export async function testChannel(what: { id: string; n: number; hooks: TeamHooks }, say: HooksSaid): Promise<void> {
  const token = await firebaseAuth().idToken()
  if (!token) {
    say({ ...what.hooks, trouble: SIGN_IN_FIRST })
    return
  }
  const back = await testTeamHook(what.id, what.n, token)
  say(back.ok ? { ...what.hooks, trouble: null } : { ...what.hooks, trouble: shareRefusalReason(back.reason, 'publish') })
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
    say({ ...what.hooks, trouble: shareRefusalReason(gone.reason, 'publish') })
    return
  }
  const heard = await listTeamHooks(what.id, token)
  say(heard.ok ? { ...what.hooks, list: heard.value, trouble: null } : { ...what.hooks, trouble: shareRefusalReason(heard.reason, 'publish') })
}

/** The URL Copy link puts on the clipboard for the active mode, or null when that mode has no link yet. */
export function activeUrlOf(sheet: Pick<Sheet, 'mode' | 'link' | 'team'>): string | null {
  return sheet.mode === 'team' ? (sheet.team?.url ?? null) : (sheet.link?.url ?? null)
}

/** Updates the sheet after a team link is made, keeping any existing public link untouched. */
export function madeTeamSheet(sheet: Sheet, own: TeamPublish): Sheet {
  return { ...sheet, doing: 'nothing', team: own, hooks: emptyHooks(), trouble: null, madeTeamHere: true }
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
        trouble: ended.reason === 'word' ? 'Your sign-in is too old for a team link. Sign in again, then try once more.' : shareRefusalReason(ended.reason, 'stop'),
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
    ended.ok ? { ...sheet, doing: 'nothing', link: null, copying: 'idle' } : { ...sheet, doing: 'nothing', trouble: shareRefusalReason(ended.reason, 'stop') },
  )
}

