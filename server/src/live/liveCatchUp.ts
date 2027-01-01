import { LIVE_CLOSE, type LiveServerMessage } from '../../../src/io/liveSession.ts'
import type { LiveCounts } from './liveAdmit.ts'
import { faultText, isAcceptedSignIn } from '../http.ts'
import { mayRead } from '../accessRules.ts'
import { matchesTeam, signInIsFresh } from '../routes/reader.ts'
import { isLive, isSameLink } from '../shareDocs.ts'
import { holdsControl, linkFreshBoundMs, type LiveDeps, type LiveTiming, type Peer, type Room } from './liveAdmit.ts'
import { askForSnapshot, readBase, type LiveSession } from './liveRecords.ts'

/*
 * Bringing a reader up to a session, and asking whether a socket may still be here. A reader is brought up by a
 * snapshot when it is past one, then by the changes kept after it; one catch-up at a time per reader, in the order
 * asked, for two at once would each read the snapshot and each send it. Who may open the link is looked at before
 * anything is sent, against the link as the room newest knows it, where that is a version newer than the read that let
 * the socket in: a delivery of a version the read already saw cannot refuse the socket, however late it arrives; a
 * revocation in a version newer than the read always wins.
 */

const fault = (error: unknown) => console.error('live session fault', faultText(error))

/** What the sessions give the catch-up to work with: the database, the clock, and the hub's own words and endings. */
import { isNewer } from './liveDb.ts'
export type CatchingUp = {
  deps: LiveDeps
  now: () => number
  counts: LiveCounts
  say(peer: Peer, message: LiveServerMessage): void
  drop(peer: Peer, code: number): void
}

/** Extra capabilities needed to catch up a reader when its room's link confirmation is overdue. */
export type CatchUpHost = CatchingUp & {
  timing: LiveTiming
  revalidate(room: Room): Promise<void>
}

/**
 * Asks the socket that holds control for a snapshot where a reader lost frames: the owner, or the reader it let write,
 * since only that socket's frame is kept. Once, for the frame the session is at; a snapshot clears the ask.
 */
export function askControllerForSnapshot(room: Room, session: LiveSession, say: CatchingUp['say'], counts: LiveCounts): void {
  if (room.base && (room.base.id !== session.id || room.base.n !== session.baseN)) room.base = undefined
  const controller = [...room.peers].find(holdsControl)
  if (controller && session.wantBase && session.id === controller.session && room.askedFor !== session.n) {
    room.askedFor = session.n
    counts.asked++
    say(controller, { type: 'snapshot-please', after: session.n })
  }
  if (!session.wantBase) room.askedFor = undefined
}

// A delayed sweep must not allow a frame through on stale authority.
export async function confirmAccess(hub: CatchUpHost, room: Room): Promise<boolean> {
  const overdue = () => hub.now() - room.verifiedAt >= linkFreshBoundMs(hub.timing)
  if (room.revalidating || overdue()) await hub.revalidate(room)
  return !room.finishing && !overdue()
}

/** Whether the socket may still be here, against the link as the room knows it where its version is newer than the read that let the socket in. A writer must still be the owner; a reader must still be let in. */
export function mayStay(hub: CatchingUp, peer: Peer): boolean {
  if (!peer.who || !peer.link) return false
  // A renewed token can change Workspace eligibility even when the link is unchanged.
  const link = isNewer(peer.room.linkVersion, peer.admittedLink) ? peer.room.link : peer.link
  if (!link) return false
  const at = hub.now()
  const admitted = isSameLink(link, peer.link) && isLive(link, new Date(at)) && isAcceptedSignIn(peer.who) && signInIsFresh(peer.who, at) && matchesTeam(link, peer.who, at)
  return admitted && (peer.role === 'writer' ? link.ownerUid === peer.link.ownerUid && link.ownerUid === peer.who.uid : mayRead(link, peer.who.uid))
}

/** Why a reader who may not stay lost the link: it changed hands or audience, or it is not the one they joined on. */
const lostTheLink = (peer: Peer): boolean => peer.room.link !== null && peer.link !== undefined && !isSameLink(peer.room.link, peer.link)

/**
 * Brings a reader up to a session, one catch-up at a time per reader and in the order asked. Nothing is sent to a
 * socket that has gone, or that may no longer open the link: that one is told and closed instead.
 */
export function catchUp(hub: CatchUpHost, room: Room, peer: Peer, session: LiveSession): Promise<void> {
  const run = peer.syncing.then(() => catchUpNow(hub, room, peer, session))
  peer.syncing = run.catch(() => {})
  return run
}

async function catchUpNow(hub: CatchUpHost, room: Room, peer: Peer, session: LiveSession): Promise<void> {
  const here = () => room.peers.has(peer) && peer.session === session.id && room.finishing === undefined
  const still = async () => {
    if (!here() || !(await confirmAccess(hub, room)) || !here()) return false
    if (mayStay(hub, peer)) return true
    hub.say(peer, { type: 'ended', reason: lostTheLink(peer) ? 'link' : 'access' })
    hub.drop(peer, LIVE_CLOSE.forbidden)
    return false
  }
  if (!(await still())) return
  if (session.baseN > peer.sentN) {
    // The link's base document can already belong to the next session. Pin the
    // validated object locally because another join can replace the cache during still().
    let base = room.base
    if (!base || base.id !== session.id || base.n !== session.baseN) {
      const stored = await readBase(hub.deps.db, room.id)
      hub.counts.snapshotsRead++
      if (!stored || stored.id !== session.id || stored.n !== session.baseN || !here()) return
      room.base = base = stored
    }
    if (!(await still())) return
    hub.say(peer, { type: 'snapshot', session: session.id, n: base.n, diagram: base.diagram })
    peer.sentN = base.n
  }
  // The ring must start right after what the reader has. Where it does not, the frames between are gone for good:
  // only a snapshot can bring the reader up to date, and every reader will get it.
  const next = peer.sentN + 1
  if (session.n >= next && !session.recent.some((one) => one.n === next)) {
    await askForSnapshot(hub.deps.db, room.id, session.id, new Date(hub.now())).catch(fault)
    return
  }
  for (const frame of session.recent) {
    if (frame.n <= peer.sentN) continue
    if (!(await still())) return
    hub.say(peer, { type: 'changes', session: session.id, n: frame.n, changes: frame.changes })
    peer.sentN = frame.n
  }
}
