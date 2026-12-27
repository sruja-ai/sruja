import { endTeamShare } from '../io/ownedShares.ts'
/*
 * What the share sheets ask of the service, kept apart from what they draw: the publish of the next
 * version, the bringing back of the latest, the channels, and the stopping. Each is told how to say
 * what became of it, the way the sheets hear of everything (`TeamSaid`, `HooksSaid`), so the part
 * that draws has no service in it and the part that asks has no sheet in it.
 */

import { compareDesigns, diffDesigns, landingBlockOf, publishedTextOf, summarizeChanges } from '../io/compare.ts'
import { otherPacksOf } from '../packs/appRegistry.ts'
import type { Landing, PublishedEntry } from '../io/compare.ts'
import { sendTeamShare } from '../io/teamPublish.ts'
import { fetchTeamHead, fetchTeamShare, fetchTeamVersion, shareRefusalReason } from '../io/share.ts'
import type { Refusal } from '../io/share.ts'
import { firebaseAuth, ownerOf, isPersonalAccount } from '../io/firebaseAuth.ts'
import { signInForTeamLinksMessage } from '../io/githubSignIn.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { Audience } from '../io/linkAccess.ts'
import { isRecord } from '../model/guards.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { pageStorage } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { useOwnLinks } from '../state/ownLinks.ts'
import { setOrigin, forgetOrigin, forgetTeamLinkRecord, originOf, ownedRecordOf, setTeamLinkRecord } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useTeamHead } from '../state/teamHead.ts'
import { emptyHooks } from './teamChannels.ts'
export { addChannel, emptyHooks, loadTeamHooks, removeChannel, testChannel } from './teamChannels.ts'
export type { HooksSaid } from './teamChannels.ts'
import { PUBLISH_ACCESS_LOST } from './share.ts'
import type { ShareSheet as Sheet, TeamLinkBlocker, TeamPublish } from './share.ts'

/** How long the Copy button says it has copied. */
export const COPIED_FOR = 2000

type Account = Pick<SignedIn, 'hd' | 'sessionFailed' | 'personalGoogle' | 'personalGithub'>

/**
 * Returns why this account cannot make a team link, or null when it can. Firebase keeps a sign-in for as long as the
 * browser does, but the service records a personal account (`isPersonalAccount`) only during the sign-in itself. An account
 * signed in before the service did so is therefore signed in everywhere, yet has to sign in once more for team links.
 */
function teamLinkBlockerOf(sheet: Sheet, who: Account | null): TeamLinkBlocker | null {
  if (!who) return 'signed-out'
  if (who.hd) return null
  if (who.sessionFailed) return 'check-unfinished'
  if (isPersonalAccount(who) && (sheet.personalEnabled || sheet.team)) return null
  if (sheet.check === 'asking') return isPersonalAccount(who) ? 'service-not-asked' : 'account-unchecked'
  return sheet.personalEnabled ? 'account-unchecked' : 'workspace-required'
}

/** Adds what the signed-in account may do to the sheet. A personal account also needs a service that takes personal team links (`personalEnabled`). */
export function withAuth(sheet: Sheet, who: Account | null, available: boolean): Sheet {
  const personalTeam = !!who && isPersonalAccount(who) && !who.hd && !who.sessionFailed
  const teamBlocker = teamLinkBlockerOf(sheet, who)
  return { ...sheet, personalTeam, ...(personalTeam ? { teamAudience: 'named' } : {}), canTeam: available, teamReady: teamBlocker === null, teamBlocker }
}

/** Whether the service asks for the proof of a person before it keeps a share. */
export const asksPerson = (check: Sheet['check']): check is string => check !== 'asking' && check !== 'none' && check !== 'no-answer'

/** What is said where what this browser kept of its last publish cannot be read: nothing goes out blind, and the latest, fetched anew, takes its place. */
const RECORD_UNREADABLE = 'What this browser kept of the last publish could not be read. Reload the latest, then publish again.'

/** What is said where the reload brought the latest back: it opens beside this drawing, and choosing what to keep is left to the person. */
const THE_LATEST_BESIDE = 'The latest opens beside this one; bring over what you want to keep.'

/** Shown when the latest version was fetched but could not be opened. */
const LATEST_NOT_OPENED = 'The latest version could not be opened here, so nothing was changed. Publish stays on the version you last published. Try again, or ask the person who published it.'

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
 * version and note it carried, so the next one stands on it. Where the link is for other people than `expectedAudience`
 * by now, nothing goes out and `recheckAccess` brings the sheet up to date.
 */
export async function publishTeamUpdate(
  what: { id: string; diagramId: string; title: string; days?: 30 | 90 | 365; note: string; team: TeamPublish; includeEvidence?: boolean; expectedAudience?: Audience; recheckAccess?: (reason?: 'audience-changed') => void },
  say: TeamSaid,
  storage: StorageLike = pageStorage(),
): Promise<void> {
  if (what.team.accessLost) return
  say({ ...what.team, publishing: true, conflict: false, summary: null })
  const uid = firebaseAuth().current()?.uid
  // The publish goes on for the diagram it was started for, whatever is opened meanwhile. Another account ends it.
  const owner = ownerOf(firebaseAuth().current())
  const isSameAccount = () => owner === ownerOf(firebaseAuth().current())
  const diagram = useDiagrams.getState().id
  const current = () => isSameAccount() && diagram === useDiagrams.getState().id
  try {
    // Read before anything is waited for: another diagram can be opened meanwhile, and must not go out on this link.
    const teamJson = useDiagrams.getState().toTeamJson(what.includeEvidence ?? false)
    const token = await firebaseAuth().idToken()
    if (!isSameAccount()) return
    if (!token) {
      say({ ...what.team, publishing: false }, signInForTeamLinksMessage())
      return
    }
    let record = ownedRecordOf(what.id, storage)
    const prior = record
    const from = originOf(what.diagramId, storage)
    const baseVersion = what.team.version ?? (from?.share === what.id ? from.version : null)
    if (record === null || (baseVersion !== null && baseVersion !== record.version)) {
      let at = baseVersion
      if (at === null) {
        const head = await fetchTeamHead(what.id, token)
        if (!isSameAccount()) return
        if (head.ok) at = head.value.version
      }
      if (at !== null) {
        const was = await fetchTeamVersion(what.id, at, token)
        if (!isSameAccount()) return
        if (was.ok) {
          // A version's own answer carries no title or lifetime, so the record keeps what this browser knew, or what this sheet would send.
          record = { version: at, note: was.value.note, summary: was.value.summary, diagramJson: JSON.stringify(was.value.diagram), publishedAt: was.value.publishedAt, title: prior?.title ?? what.title, days: prior?.days ?? what.days ?? 90, publisherUid: uid }
          setTeamLinkRecord(what.id, record, storage)
        } else if (was.reason === 'restricted') {
          if (uid) forgetTeamLinkRecord(what.id, uid, storage)
          say({ ...what.team, publishing: false, accessLost: true, summary: null }, PUBLISH_ACCESS_LOST)
          what.recheckAccess?.()
          return
        }
      }
    }
    // A link this sheet knows a version of is published on that version, never blind: where no base can be read for it, nothing goes out.
    if (baseVersion !== null && record?.version !== baseVersion) {
      say({ ...what.team, publishing: false }, RECORD_UNREADABLE)
      return
    }

    // The change is said from what went out to what stands, as the team link carries them: every
    // drawing of the link, not the first alone — a change inside a drawing beneath is a change the
    // team is told of. Each changed diagram is evaluated under its own previous and proposed packs.
    const parsedTeam = JSON.parse(teamJson) as unknown
    const outgoing = bundleDiagramsOf(parsedTeam, what.diagramId)
    const published = record === null ? outgoing : bundleDiagramsOf(JSON.parse(record.diagramJson), what.diagramId)
    // A connection that went, or one whose ends moved, is named from the drawing it stands in first, then from the
    // one it came from: a block the later version dropped is still a name, never a raw id.
    const named = (drawing: Model) => {
      const blocks = new Map(drawing.nodes.map((node) => [node.id, node.name]))
      const labelled = new Map(drawing.edges.map((edge) => [edge.id, edge.label ?? '']))
      return (id: string) => blocks.get(id) ?? labelled.get(id) ?? ''
    }
    const publishedById = new Map(published.flatMap((one) => (typeof one.id === 'string' ? [[one.id, one] as const] : [])))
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
      const questions = compareDesigns(before, after, await otherPacksOf(before), await otherPacksOf(after))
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
    if (!isSameAccount()) return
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
        expectedAudience: what.expectedAudience,
        ...(landing !== undefined ? { landing } : {}),
      },
      token,
    )
    // The service has answered for this diagram, so what it said is kept even when another one is open by now.
    const tell: TeamSaid = (team, trouble) => { if (current()) say(team, trouble) }
    if (made.ok) {
      const version = made.value.version ?? (record?.version ?? 0) + 1
      // The record keeps the title and lifetime this publish went out under, so the sheet that opens next sends them again.
      const publishedAt = made.value.publishedAt ?? new Date().toISOString()
      setTeamLinkRecord(
        what.id,
        {
          version,
          note: what.note, summary,
          ...(landing !== undefined ? { landing } : {}),
          diagramJson: teamJson,
          includesEvidence: what.includeEvidence ?? false,
          publishedAt,
          title: made.value.title ?? (what.title || record?.title || ''),
          days: what.days ?? record?.days ?? 90,
          publisherUid: uid,
        },
        storage,
      )
      setOrigin(what.diagramId, { share: what.id, version }, storage)
      if (current()) useTeamHead.getState().noteTeamPublish(what.id, { version, publishedAt, note: what.note, ...(landing !== undefined ? { landing } : {}) })
      useOwnLinks.getState().setLinkEnd(what.id, made.value.expiresAt)
      // The trouble said of an earlier try is cleared with the success, so a stale reason never outlives it.
      tell({ ...what.team, until: made.value.expiresAt, version, publishing: false, conflict: false, note: what.note, summary }, null)
      return
    }
    if (made.reason === 'none' && record !== null) {
      // The link is gone for everyone, so this copy can be shared again under a new one.
      if (uid) forgetTeamLinkRecord(what.id, uid, storage)
      forgetOrigin(what.diagramId, storage)
      tell({ ...what.team, publishing: false, accessLost: true, summary: null }, 'This team link no longer works, so nothing was published. Your copy and its changes are still here.')
      return
    }
    if (made.reason === 'publish-access') {
      if (uid) forgetTeamLinkRecord(what.id, uid, storage)
      tell({ ...what.team, publishing: false, accessLost: true, summary: null }, PUBLISH_ACCESS_LOST)
      // The refusal does not say whether the link still opens for this person. The access does, and what to do if not.
      if (current()) what.recheckAccess?.()
      return
    }
    if (made.reason === 'version') {
      // Beaten by a newer publish: the sheet says so, and the latest stays on offer below.
      tell({ ...what.team, publishing: false, conflict: true, summary })
      return
    }
    if (made.reason === 'audience' && current()) what.recheckAccess?.('audience-changed')
    tell(
      { ...what.team, publishing: false, summary },
      publishRefusalReason(made.reason, record !== null && record !== undefined),
    )
  } catch {
    if (!current()) return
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
 * comes to nothing, or a version that cannot be opened, leaves the conflict standing, so the way back is offered again.
 */
export async function reloadLatestTeam(
  what: { id: string; team: TeamPublish; /** False once the sheet that asked has closed. Nothing is then recorded or opened. */ isWanted?: () => boolean },
  say: TeamSaid,
  storage: StorageLike = pageStorage(),
): Promise<void> {
  const isWanted = what.isWanted ?? (() => true)
  const uid = firebaseAuth().current()?.uid
  const diagram = useDiagrams.getState().id
  const owner = ownerOf(firebaseAuth().current())
  const current = () => owner === ownerOf(firebaseAuth().current()) && diagram === useDiagrams.getState().id
  const token = await firebaseAuth().idToken()
  if (!current()) return
  if (!token) {
    say({ ...what.team, publishing: false }, signInForTeamLinksMessage())
    return
  }
  const fetched = await fetchTeamShare(what.id, token, true)
  if (!current() || !isWanted()) return
  if (!fetched.ok) {
    const lost = fetched.reason === 'restricted'
    if (lost && uid) forgetTeamLinkRecord(what.id, uid, storage)
    say(lost ? { ...what.team, accessLost: true, summary: null } : what.team, shareRefusalReason(fetched.reason, 'open'))
    return
  }
  const record = ownedRecordOf(what.id, storage)
  // A reply that does not say its version is not opened: a guess could let the next publish replace a newer one.
  const { version } = fetched.value
  const opened = version !== undefined && (await useDiagrams.getState().openTeamVersion(what.id, version, JSON.stringify(fetched.value.diagram), isWanted, true, fetched.value.linkMadeAt))
  if (owner !== ownerOf(firebaseAuth().current())) return
  if (!opened) {
    // The next publish stands on the latest only once the person has it in front of them, so the conflict stays.
    if (isWanted()) say({ ...what.team }, LATEST_NOT_OPENED)
    return
  }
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
      publisherUid: uid,
    },
    storage,
  )
  say({ ...what.team, until: fetched.value.expiresAt, version, conflict: false, summary: null }, THE_LATEST_BESIDE)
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
      apply((sheet) => ({ ...sheet, doing: 'nothing', trouble: signInForTeamLinksMessage() }))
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

