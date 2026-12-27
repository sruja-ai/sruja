import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { LIVE_CLOSE, LIVE_LIMITS, type LiveEnd, type LiveFrame, type LiveServerMessage, type LiveStatus } from '../../../src/io/liveSession.ts'
import { faultText, isAcceptedSignIn } from '../http.ts'
import { mayRead } from '../accessRules.ts'
import type { ShareRecord } from '../records.ts'
import { matchesTeam, signInIsFresh } from '../routes/reader.ts'
import { SUMMARY_FIELDS, fromData, isLive, isSameLink } from '../shareDocs.ts'
import { LEASE_MS, NO_TRANSPORT, TIMING, admitJoin, admitStart, renew, type Admitting, type LiveCounts, type LiveDeps, type LiveTiming, type Peer, type Room } from './liveAdmit.ts'
import { checkFrame, parseMessage, type KeptFrame } from './liveRules.ts'
import { LIVE_COLLECTION, WATCH_FIELDS, askForSnapshot, endSession, isRunning, readBase, readSession, renewLease, sessionOf, writeFrame, type LiveSession } from './liveRecords.ts'
import { refuseUpgrade, upgradeWebSocket } from './ws.ts'

/*
 * The live sessions of one service instance. A socket is opened at `/s/<id>/live` from a named page, signs in with its
 * first message (`liveAdmit.ts`), and is then the writer of the link's session (the owner alone) or a reader who opted
 * in. Each instance with a socket on a link watches two documents: the link, for who may open it now, and the session,
 * for every frame the writer's instance keeps. So a frame written on one instance reaches the readers of another, a
 * reader removed from the link is closed at once, and nothing here reads the link per frame.
 *
 * Nothing here knows a diagram: a frame is checked against its bounds and its number, kept, and passed on.
 */

export type { LiveCounts, LiveDeps, LiveTiming } from './liveAdmit.ts'

const SOCKET_LIMIT = 500
const PATH = /^\/s\/([A-Za-z0-9_-]{16})\/live$/
const MINUTE = 60_000
const fault = (error: unknown) => console.error('live session fault', faultText(error))

export type LiveSessions = {
  /** Answers an upgrade of the Node server: the handshake, or a refusal before it. Never throws. */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void
  /** Checks what time ends: sign-ins, leases and the limits of a session. Runs on its own every few seconds. */
  sweep(): Promise<void>
  /** Ends every session this instance writes and every socket, for a shutdown. */
  close(): Promise<void>
  /** The session running on the link now, or null. Asked after the caller was let in. */
  status(record: ShareRecord): Promise<LiveStatus>
  size(): number
  counts(): LiveCounts
}

export function liveSessions(deps: LiveDeps): LiveSessions {
  const now = deps.now ?? Date.now
  const date = () => new Date(now())
  const timing: LiveTiming = { ...TIMING, ...deps.timing }
  const rooms = new Map<string, Room>()
  const counts: LiveCounts = { started: 0, joined: 0, frames: 0, snapshotsRead: 0, asked: 0, ended: 0 }
  let sockets = 0
  let closed = false
  const interval = setInterval(() => sweep().catch(fault), timing.sweepMs)
  interval.unref()

  /** Sends one message, and ends a socket that has fallen too far behind to read what it was sent. */
  const say = (peer: Peer, message: LiveServerMessage): void => {
    if (peer.transport.pending() > LIVE_LIMITS.bufferBytes) return drop(peer, LIVE_CLOSE.refused)
    peer.transport.send(JSON.stringify(message))
    if (peer.transport.pending() > LIVE_LIMITS.bufferBytes) drop(peer, LIVE_CLOSE.refused)
  }

  /** Ends one socket. The room goes with its last socket; a writer's end ends the session. */
  const drop = (peer: Peer, code: number): void => {
    if (!peer.room.peers.has(peer)) return
    peer.room.peers.delete(peer)
    clearTimeout(peer.authTimer)
    peer.transport.close(code)
    if (peer.role === 'writer' && peer.room.session && peer.room.session.id === peer.session) endNow(peer.room, 'owner')
    else if (!peer.room.peers.size) closeRoom(peer.room)
  }

  const closeRoom = (room: Room) => {
    room.stopLink?.()
    room.stopSession?.()
    clearTimeout(room.expire)
    if (rooms.get(room.id) === room) rooms.delete(room.id)
  }

  const roomFor = (id: string): Room => {
    const found = rooms.get(id)
    if (found) return found
    const room: Room = { id, peers: new Set(), link: null, session: null }
    rooms.set(id, room)
    room.stopLink = deps.db.watch('shares', id, SUMMARY_FIELDS, (data) => onLink(room, data))
    room.stopSession = deps.db.watch(LIVE_COLLECTION, id, WATCH_FIELDS, (data) => onSession(room, sessionOf(data)).catch(fault))
    return room
  }

  /** Ends the session for every socket in the room, and writes the end where it is still running. Whoever gets there first ends it. */
  const finish = async (room: Room, reason: LiveEnd): Promise<void> => {
    if (room.finishing) return
    room.finishing = reason
    counts.ended++
    const session = room.session
    if (session && session.end === undefined) await endSession(deps.db, room.id, { id: session.id }, reason, date()).catch(fault)
    for (const peer of [...room.peers]) {
      room.peers.delete(peer)
      clearTimeout(peer.authTimer)
      say(peer, { type: 'ended', reason })
      peer.transport.close(LIVE_CLOSE.ended)
    }
    closeRoom(room)
  }

  /** Ends the room from a path that cannot await it. */
  const endNow = (room: Room, reason: LiveEnd): void => {
    finish(room, reason).catch(fault)
  }

  /** Checks every socket in the room against the link as it is now. */
  const recheck = (room: Room): void => {
    if (!room.session || room.session.end !== undefined || room.finishing) return
    const at = now()
    const link = room.link
    // Expiry cuts the session off with or without a write; a link that is gone is not the one this session was for.
    if (!link) return endNow(room, 'link')
    if (!isLive(link, date())) return endNow(room, 'expired')
    for (const peer of [...room.peers]) {
      if (!peer.who || !peer.link) continue
      const same = isSameLink(link, peer.link)
      const admitted = same && isAcceptedSignIn(peer.who) && signInIsFresh(peer.who, at) && matchesTeam(link, peer.who, at)
      const allowed = admitted && (peer.role === 'writer' ? link.ownerUid === peer.link.ownerUid && link.ownerUid === peer.who.uid : mayRead(link, peer.who.uid))
      if (allowed) continue
      if (peer.role === 'writer') return endNow(room, same ? 'access' : 'link')
      say(peer, { type: 'ended', reason: same ? 'access' : 'link' })
      drop(peer, LIVE_CLOSE.forbidden)
    }
  }

  /** The link changed, or is gone: who may still be here, and when its time ends. */
  const onLink = (room: Room, data: Record<string, unknown> | null): void => {
    room.link = data ? fromData(room.id, data) : null
    clearTimeout(room.expire)
    if (room.link) {
      // A timer cannot wait more than a browser's int; a link that lives longer is caught by the sweep before then.
      room.expire = setTimeout(() => endNow(room, 'expired'), Math.min(Math.max(0, room.link.expiresAt.getTime() - now()), 2 ** 31 - 1))
      room.expire.unref()
    }
    recheck(room)
  }

  /** The session changed: ended, run out, or one frame further. */
  const onSession = async (room: Room, session: LiveSession | null): Promise<void> => {
    const before = room.session
    room.session = session
    if (!room.peers.size || room.finishing) return
    const bound = [...room.peers].some((peer) => peer.who && peer.session !== '' && (session === null || peer.session === session.id))
    // No document yet is no session yet. One that was there and is gone, or one that ended, matters only to the
    // sockets bound to it: a socket still signing in is making a session of its own.
    if (!session) return before && before.id && bound ? finish(room, 'link') : undefined
    if (!bound) return
    if (session.end !== undefined) return finish(room, session.end)
    if (session.expiresAt.getTime() <= now()) {
      // The writer's instance stopped renewing the lease, as a crash leaves it.
      await endSession(deps.db, room.id, { leaseOut: true }, 'lease', date()).catch(fault)
      return finish(room, 'lease')
    }
    if (room.base && room.base.n !== session.baseN) room.base = undefined
    const writer = [...room.peers].find((peer) => peer.role === 'writer')
    if (writer && session.wantBase && session.id === writer.session && room.askedFor !== session.n) {
      room.askedFor = session.n
      counts.asked++
      say(writer, { type: 'snapshot-please', after: session.n })
    }
    if (!session.wantBase) room.askedFor = undefined
    for (const peer of [...room.peers]) {
      // A socket still signing in is bound by its own admission, which has the session as it read it.
      if (!peer.who) continue
      if (peer.session !== session.id) {
        say(peer, { type: 'ended', reason: 'owner' })
        drop(peer, LIVE_CLOSE.ended)
      } else if (peer.role === 'reader') await catchUp(room, peer, session)
    }
  }

  /** Brings a reader up to the session as it is: the snapshot if it is past one, then the changes kept after it. */
  const catchUp = async (room: Room, peer: Peer, session: LiveSession): Promise<void> => {
    if (!room.peers.has(peer) || session.id !== peer.session) return
    if (session.baseN > peer.sentN) {
      if (!room.base || room.base.n !== session.baseN) {
        // Read once per snapshot per instance, whatever the readers.
        const base = await readBase(deps.db, room.id)
        counts.snapshotsRead++
        if (!base) return
        room.base = base
      }
      if (room.base.n <= peer.sentN) return
      say(peer, { type: 'snapshot', session: session.id, n: room.base.n, diagram: room.base.diagram })
      peer.sentN = room.base.n
    }
    // The ring must start right after what the reader has. Where it does not, the frames between are gone for good:
    // only a snapshot can bring the reader up to date, and every reader will get it.
    const next = peer.sentN + 1
    if (session.n >= next && !session.recent.some((one) => one.n === next)) {
      await askForSnapshot(deps.db, room.id, session.id, date()).catch(fault)
      return
    }
    for (const frame of session.recent) {
      if (frame.n <= peer.sentN) continue
      say(peer, { type: 'changes', session: session.id, n: frame.n, changes: frame.changes })
      peer.sentN = frame.n
    }
  }

  /** Keeps one frame for the writer, one write at a time and in the order sent. */
  const frame = (peer: Peer, message: LiveFrame): void => {
    peer.writing = peer.writing
      .then(async () => {
        if (!peer.room.peers.has(peer) || peer.role !== 'writer') return
        const kept = checkFrame(message, { n: peer.writtenN, baseN: peer.writtenBaseN }, peer.rate!, now())
        if (!kept.ok) return say(peer, { type: 'refused', reason: kept.reason, ...(kept.n === undefined ? {} : { n: kept.n }), ...(kept.kept === undefined ? {} : { kept: kept.kept }) })
        const written = await writeFrame(deps.db, peer.room.id, peer.writer!, kept as KeptFrame, date(), LEASE_MS)
        if (written === 'ok') {
          peer.writtenN = kept.n
          if (kept.snapshot !== undefined) peer.writtenBaseN = kept.n
          counts.frames++
          say(peer, { type: 'ack', n: kept.n })
        } else if (written === 'gone') drop(peer, LIVE_CLOSE.forbidden)
        else await finish(peer.room, 'limit')
      })
      .catch(fault)
  }

  const hub: Admitting = { deps, now, counts, say, drop, recheck, catchUp }

  const onMessage = (peer: Peer, text: string): void => {
    const parsed = parseMessage(text)
    if (!parsed.ok) return peer.who ? say(peer, { type: 'refused', reason: 'shape' }) : drop(peer, LIVE_CLOSE.unauthorized)
    const message = parsed.message
    if (!peer.who) {
      if (message.type === 'start') return void admitStart(hub, peer, message).catch(fault)
      if (message.type === 'join') return void admitJoin(hub, peer, message).catch(fault)
      return drop(peer, LIVE_CLOSE.unauthorized)
    }
    if (message.type === 'renew') return void renew(hub, peer, message.token).catch(fault)
    if (message.type === 'frame') return peer.role === 'writer' ? frame(peer, message) : drop(peer, LIVE_CLOSE.forbidden)
    if (message.type === 'end') return peer.role === 'writer' ? endNow(peer.room, 'owner') : drop(peer, LIVE_CLOSE.refused)
    return drop(peer, LIVE_CLOSE.refused)
  }

  /** The socket is gone. A writer's going ends its session; a reader's changes nothing but the count. */
  const gone = (peer: Peer): void => {
    sockets--
    clearTimeout(peer.authTimer)
    const room = peer.room
    if (!room.peers.delete(peer)) return
    if (peer.role === 'writer' && room.session && room.session.id === peer.session) endNow(room, 'owner')
    else if (!room.peers.size) closeRoom(room)
  }

  const upgrade: LiveSessions['upgrade'] = (req, socket, head) => {
    try {
      const id = PATH.exec(new URL(req.url ?? '/', 'http://share.invalid').pathname)?.[1]
      if (!id) return refuseUpgrade(socket, 404)
      const origin = req.headers.origin
      if (!origin || !deps.allowedOrigins.split(',').some((one) => one.trim() === origin)) return refuseUpgrade(socket, 403)
      if (sockets >= SOCKET_LIMIT || closed) return refuseUpgrade(socket, 503)
      // The room and the peer are made before the handshake is read, so a first frame that came with the handshake is not lost.
      const room = roomFor(id)
      const peer: Peer = { id: crypto.randomUUID(), transport: NO_TRANSPORT, room, role: 'signing-in', session: '', writtenN: 0, writtenBaseN: 0, writing: Promise.resolve(), sentN: 0, renewWindow: 0, renews: 0 }
      room.peers.add(peer)
      const transport = upgradeWebSocket(req, socket, head, { onMessage: (text) => onMessage(peer, text), onClose: () => gone(peer) }, {
        maxPayload: LIVE_LIMITS.wireBytes, pingMs: timing.pingMs, idleMs: timing.idleMs, closeGraceMs: timing.closeGraceMs,
      })
      if (typeof transport === 'number') {
        room.peers.delete(peer)
        if (!room.peers.size) closeRoom(room)
        return refuseUpgrade(socket, transport)
      }
      peer.transport = transport
      // A first frame that came with the handshake was read by now, and may have ended this socket already.
      if (!room.peers.has(peer)) return transport.destroy()
      sockets++
      peer.authTimer = setTimeout(() => drop(peer, LIVE_CLOSE.unauthorized), timing.authMs)
      peer.authTimer.unref()
    } catch (error) {
      fault(error)
      socket.destroy()
    }
  }

  async function sweep(): Promise<void> {
    if (closed) return
    const at = now()
    for (const room of [...rooms.values()]) {
      if (!room.peers.size) {
        closeRoom(room)
        continue
      }
      // The link's own time ended: the sweep says so where the timer could not wait that long.
      if (room.link && room.link.expiresAt.getTime() <= at && room.session && room.session.end === undefined) {
        await finish(room, 'expired')
        continue
      }
      const session = room.session
      if (session && session.end === undefined) {
        if (at - session.startedAt.getTime() >= LIVE_LIMITS.minutes * MINUTE) {
          await finish(room, 'limit')
          continue
        }
        const writer = [...room.peers].find((peer) => peer.role === 'writer')
        if (writer) {
          if (session.expiresAt.getTime() - at < LEASE_MS / 2) await renewLease(deps.db, room.id, writer.writer!, date(), LEASE_MS).catch(fault)
        } else if (session.expiresAt.getTime() <= at) {
          await finish(room, 'lease')
          continue
        }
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
    }
  }

  return {
    upgrade,
    sweep,
    async close() {
      closed = true
      clearInterval(interval)
      for (const room of [...rooms.values()]) {
        if (room.session && room.session.end === undefined) await endSession(deps.db, room.id, { id: room.session.id }, 'shutdown', date()).catch(fault)
        for (const peer of [...room.peers]) {
          room.peers.delete(peer)
          say(peer, { type: 'ended', reason: 'shutdown' })
          peer.transport.close(1001, 'shutdown')
        }
        closeRoom(room)
      }
    },
    async status(record) {
      const session = await readSession(deps.db, record.id)
      if (!session || !isRunning(session, date()) || session.linkMadeAt.getTime() !== record.createdAt.getTime()) return { live: null }
      return { live: { session: session.id, startedAt: session.startedAt.toISOString(), n: session.n } }
    },
    size: () => [...rooms.values()].reduce((sum, room) => sum + room.peers.size, 0),
    counts: () => ({ ...counts }),
  }
}
