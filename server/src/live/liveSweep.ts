import { LIVE_CLOSE, LIVE_LIMITS, type LiveEnd, type LiveServerMessage } from '../../../src/io/liveSession.ts'
import { faultText } from '../http.ts'
import { LEASE_MS, type LiveDeps, type Peer, type Room, type LiveTiming } from './liveAdmit.ts'
import { sweepControl } from './liveControlRoom.ts'
import { renewLease } from './liveRecords.ts'

/*
 * What time ends, checked every few seconds on every instance: a link's own expiry, a session's minutes, a lease that
 * has run out, a lease soon to, a grant of control's lease, a request for control nobody answered, a sign-in that ran
 * out and was not renewed, and a room's word on its link grown old, which is read again for the whole room. Nothing
 * here decides who may be where: it ends what has run its course and asks for what should be renewed or read.
 */

const MINUTE = 60_000
const fault = (error: unknown) => console.error('live session fault', faultText(error))

/** What the sweep needs of the sessions: the rooms, the clock's word through them, and the hub's own endings. */
export type Sweeping = {
  deps: LiveDeps
  now: () => number
  date: () => Date
  rooms: Map<string, Room>
  timing: LiveTiming
  say(peer: Peer, message: LiveServerMessage): void
  drop(peer: Peer, code: number, reason?: LiveEnd): void
  closeRoom(room: Room): void
  finish(room: Room, reason: LiveEnd, writerKey?: string, writeEnd?: boolean): Promise<void>
  /** Ends a session whose lease has run out where it has run out still; false where it was renewed meanwhile. */
  expireLease(room: Room): Promise<boolean>
  /** Reads the link again for the room, bounded, and ends the room where the read fails or does not come back. */
  revalidate(room: Room): Promise<void>
}

/** Checks every room this instance holds against the time, and ends or renews what the time says. */
export async function sweepRooms(hub: Sweeping): Promise<void> {
  const { deps, now, date, rooms, timing, say, drop, closeRoom, finish, expireLease, revalidate } = hub
  const at = now()
  await Promise.all([...rooms.values()].map(async (room) => {
    if (!room.peers.size) {
      closeRoom(room)
      return
    }
    // The link's own time ended: the sweep says so where the timer could not wait that long.
    if (room.link && room.link.expiresAt.getTime() <= at && room.session && room.session.end === undefined) {
      await finish(room, 'expired')
      return
    }
    const session = room.session
    if (session && session.end === undefined) {
      if (at - session.startedAt.getTime() >= LIVE_LIMITS.minutes * MINUTE) {
        await finish(room, 'limit')
        return
      }
      // A lease that has run out is ended where it has run out still, by whichever instance notices: a renewal
      // that landed meanwhile keeps the session, and this instance goes on to hear of it.
      if (session.expiresAt.getTime() <= at && (await expireLease(room))) return
      const writer = [...room.peers].find((peer) => peer.role === 'writer')
      if (writer && session.expiresAt.getTime() - at < LEASE_MS / 2) await renewLease(deps.db, room.id, writer.writer!, date(), LEASE_MS).catch(fault)
      // A grant's lease is kept in time the same way, and a request the owner has not answered is removed.
      if (session.controller || session.requests.length) await sweepControl(hub, room, session, at)
    }
    // The room's word on the link grows old even where the watch says nothing, as a stalled one does not: it is read
    // again for everyone signed in to the room. A read at a time, so none overlap; the room ends where the read cannot
    // be made.
    if (at - room.verifiedAt >= timing.linkFreshMs && [...room.peers].some((peer) => peer.who)) {
      await revalidate(room)
      if (room.finishing) return
    }
    for (const peer of [...room.peers]) {
      if (peer.tokenExp !== undefined && peer.who) {
        if (peer.tokenExp <= at && peer.renewAt === undefined) {
          peer.renewAt = at
          say(peer, { type: 'renew' })
        } else if (peer.renewAt !== undefined && at - peer.renewAt >= LIVE_LIMITS.renewSeconds * 1000) {
          drop(peer, LIVE_CLOSE.unauthorized)
        }
      }
      if (room.peers.has(peer) && peer.transport.pending() > LIVE_LIMITS.bufferBytes) drop(peer, LIVE_CLOSE.refused)
    }
  }))
}
