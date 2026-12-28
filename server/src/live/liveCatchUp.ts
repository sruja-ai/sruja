import { LIVE_CLOSE, type LiveServerMessage } from '../../../src/io/liveSession.ts'
import type { LiveCounts } from './liveAdmit.ts'
import { faultText, isAcceptedSignIn } from '../http.ts'
import { mayRead } from '../accessRules.ts'
import { matchesTeam, signInIsFresh } from '../routes/reader.ts'
import { isLive, isSameLink } from '../shareDocs.ts'
import { linkFreshBoundMs, type LiveDeps, type LiveTiming, type Peer, type Room } from './liveAdmit.ts'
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

/** Whether the socket may still be here, against the link as the room knows it where its version is newer than the read that let the socket in. A writer must still be the owner; a reader must still be let in. */
export function mayStay(hub: CatchingUp, peer: Peer): boolean {
  if (!peer.who || !peer.link) return false
  // Nothing known of the link in a version newer than the one the read that let the socket in saw: that read is still the newest word on it.
  if (!isNewer(peer.room.linkVersion, peer.admittedLink)) return true
  const link = peer.room.link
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
  const bound = linkFreshBoundMs(hub.timing)
  // Who may open the link is looked at again before anything is sent: a removal the watch has seen counts at once,
  // and if the room's link confirmation is overdue past the sweep bound, confirm with a fresh read first.
  const fresh = async () => {
    if (!here()) return false
    if (hub.now() - room.verifiedAt >= bound) {
      await hub.revalidate(room)
      if (!here() || hub.now() - room.verifiedAt >= bound) return false
    }
    return true
  }
  const still = async () => {
    if (!(await fresh())) return false
    if (mayStay(hub, peer)) return true
    hub.say(peer, { type: 'ended', reason: lostTheLink(peer) ? 'link' : 'access' })
    hub.drop(peer, LIVE_CLOSE.forbidden)
    return false
  }
  if (!(await still())) return
  if (session.baseN > peer.sentN) {
    if (!room.base || room.base.n !== session.baseN) {
      // Read once per snapshot per instance, whatever the readers.
      const base = await readBase(hub.deps.db, room.id)
      hub.counts.snapshotsRead++
      if (!base || !here()) return
      room.base = base
    }
    if (room.base.n <= peer.sentN) return
    if (!(await still())) return
    hub.say(peer, { type: 'snapshot', session: session.id, n: room.base.n, diagram: room.base.diagram })
    peer.sentN = room.base.n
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
