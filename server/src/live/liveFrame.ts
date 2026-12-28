import { LIVE_CLOSE, type LiveEnd, type LiveFrame } from '../../../src/io/liveSession.ts'
import { faultText } from '../http.ts'
import { LEASE_MS, holdsControl, type Peer, type Room } from './liveAdmit.ts'
import { confirmAccess, type CatchUpHost } from './liveCatchUp.ts'
import { checkFrame, type KeptFrame } from './liveRules.ts'
import { writeFrame, type FrameHolder } from './liveRecords.ts'

/*
 * Keeping one frame from the socket that holds control, one write at a time and in the order sent. The room's word on
 * who holds control spares a write where it says the socket does not; the store decides it in the write itself, under
 * the generation the sender holds, so a frame held up on the way from a socket that has lost control since is not kept
 * on any instance. The link is confirmed before the write as before any delivery, so a frame is never kept on a stale
 * word of who may open the link.
 */

const fault = (error: unknown) => console.error('live session fault', faultText(error))

/** What keeping a frame needs of the sessions: the database, the clock, the hub's own words, with the reason a socket is ended under, its accounting of work against the store, and its ending of a room. */
export type FrameHost = Omit<CatchUpHost, 'drop'> & {
  drop(peer: Peer, code: number, reason?: LiveEnd): void
  date: () => Date
  track(work: Promise<unknown>): Promise<unknown>
  /** Ends the room and its session, writing the end only where `writeEnd` is true: false where the end is already in the store, made under its own condition. */
  finish(room: Room, reason: LiveEnd, writerKey?: string, writeEnd?: boolean): Promise<void>
}

/** The key a frame is kept under: the owner's, with the generation it holds, or a reader's own key and the generation of its grant. */
export const holderOf = (peer: Peer): FrameHolder =>
  peer.writer !== undefined ? { writer: peer.writer, ...(peer.controlG === undefined ? {} : { g: peer.controlG }) } : { key: peer.key, g: peer.controlG!, session: peer.session }

export function keepFrame(host: FrameHost, peer: Peer, message: LiveFrame): void {
  const { deps, now, counts, say, drop, date } = host
  peer.writing = host.track(
    peer.writing
      .then(async () => {
        if (!(await confirmAccess(host, peer.room))) {
          if (!peer.room.finishing && peer.room.peers.has(peer)) drop(peer, LIVE_CLOSE.unavailable, 'fault')
          return
        }
        if (!peer.room.peers.has(peer)) return
        // A reader proves its grant with the generation it was given; the owner's frames carried none before control, and may still.
        if (!holdsControl(peer) || (peer.role === 'reader' && message.g !== peer.controlG)) return say(peer, { type: 'refused', reason: 'control', n: message.n })
        const kept = checkFrame(message, { n: peer.writtenN, baseN: peer.writtenBaseN }, peer.rate!, now())
        if (!kept.ok) return say(peer, { type: 'refused', reason: kept.reason, ...(kept.n === undefined ? {} : { n: kept.n }), ...(kept.kept === undefined ? {} : { kept: kept.kept }) })
        let written: Awaited<ReturnType<typeof writeFrame>>
        try {
          written = await writeFrame(deps.db, peer.room.id, holderOf(peer), kept as KeptFrame, date(), LEASE_MS)
        } catch (error) {
          // Not kept, and nothing wrong with the frame: its number is still the next one, and the sender is told to send it again.
          fault(error)
          if (peer.room.peers.has(peer)) say(peer, { type: 'refused', reason: 'retry', n: kept.n })
          return
        }
        if (written === 'ok') {
          peer.writtenN = kept.n
          if (kept.snapshot !== undefined) peer.writtenBaseN = kept.n
          counts.frames++
          say(peer, { type: 'ack', n: kept.n })
        } else if (written === 'gone') drop(peer, LIVE_CLOSE.forbidden)
        // Not kept: the document said another socket holds control, or this one at another generation. Its `control` says where to write on from.
        else if (written === 'control') say(peer, { type: 'refused', reason: 'control', n: kept.n })
          // Both ends were written by the frame's own transaction, under its own condition: the room is only told.
          else await host.finish(peer.room, written, undefined, false)
      })
      .catch(fault),
  )
}
