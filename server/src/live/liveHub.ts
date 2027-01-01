import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { LIVE_CLOSE, LIVE_LIMITS, type LiveEnd, type LiveServerMessage, type LiveStatus } from '../../../src/io/liveSession.ts'
import { faultText } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import { askControllerForSnapshot, catchUp, mayStay, type CatchUpHost } from './liveCatchUp.ts'
import { admitted, isControlMessage, leaveControl, onControlMessage, reconcileControl, type ControlHost } from './liveControlRoom.ts'
import { keepFrame, type FrameHost } from './liveFrame.ts'
import { NO_TRANSPORT, TIMING, admitJoin, admitStart, holdsControl, renew, type Admitting, type LiveCounts, type LiveDeps, type LiveTiming, type Peer, type Room } from './liveAdmit.ts'
import { onLink, recheck, revalidate, sawLinkRead, type Linking } from './liveLink.ts'
import { parseMessage } from './liveRules.ts'
import { LIVE_COLLECTION, endSession, liveStatus, sessionOf, type LiveSession } from './liveRecords.ts'
import { viewerReports } from './liveViewers.ts'
import { sweepRooms } from './liveSweep.ts'
import { refuseUpgrade, upgradeWebSocket } from './ws.ts'

/*
 * The live sessions of one service instance. A socket is opened at `/s/<id>/live` from a named page, signs in with its
 * first message (`liveAdmit.ts`), and is then the writer of the link's session (the owner alone) or a reader who opted
 * in. Each instance with a socket on a link watches two documents: the link, for who may open it now, and the session,
 * for every frame the writer's instance keeps. So a frame written on one instance reaches the readers of another, a
 * reader removed from the link is closed at once, and nothing here reads the link per frame.
 *
 * The owner starts in control of the drawing and may let one reader write for a while (`liveControlRoom.ts`); only the
 * socket that holds control keeps a frame, and a reader's is kept under the generation of its grant. While a reader
 * holds control the owner's socket is sent what readers are, so the owner's copy is current when control comes back.
 *
 * A watch that has failed for good delivers nothing more, and what it last said is worth nothing after that: the room
 * it watched ends, with the session in it, rather than go on delivering to people it can no longer vouch for.
 *
 * Nothing here knows a diagram: a frame is checked against its bounds, its number and the shape of its changes, kept,
 * and passed on.
 */

export type { LiveCounts, LiveDeps, LiveTiming } from './liveAdmit.ts'

const SOCKET_LIMIT = 500
const PATH = /^\/s\/([A-Za-z0-9_-]{16})\/live$/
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
  /** Sockets this instance holds, counted from each one's handshake. */
  sockets(): number
  size(): number
  counts(): LiveCounts
}

export function liveSessions(deps: LiveDeps): LiveSessions {
  const now = deps.now ?? Date.now
  const date = () => new Date(now())
  const timing: LiveTiming = { ...TIMING, ...deps.timing }
  const rooms = new Map<string, Room>()
  const counts: LiveCounts = { started: 0, joined: 0, frames: 0, snapshotsRead: 0, asked: 0, ended: 0 }
  const sockets = new Set<Peer>()
  let closed = false
  const interval = setInterval(() => sweep().catch(fault), timing.sweepMs)
  interval.unref()
  /** What the rooms have started against the store and not seen the end of, so that stopping waits for it. */
  const inFlight = new Set<Promise<unknown>>()
  /** Notes a piece of work against the store until it settles: it is awaited, within a bound, before the instance stops. */
  const track = <T>(work: Promise<T>): Promise<T> => {
    inFlight.add(work)
    void work.then(
      () => inFlight.delete(work),
      () => inFlight.delete(work),
    )
    return work
  }

  /** Sends one message, and ends a socket that has fallen too far behind to read what it was sent. */
  const say = (peer: Peer, message: LiveServerMessage): void => {
    if (peer.transport.pending() > LIVE_LIMITS.bufferBytes) return drop(peer, LIVE_CLOSE.refused)
    peer.transport.send(JSON.stringify(message))
    if (peer.transport.pending() > LIVE_LIMITS.bufferBytes) drop(peer, LIVE_CLOSE.refused)
  }

  /** What a socket's going means for the room: a writer's end ends its session, by the key it wrote with, whether or not the room has heard of the session; a reader that held control, or asked for it, gives it back; the room goes with its last socket. */
  const departed = (peer: Peer, reason: LiveEnd): void => {
    if (peer.role === 'writer' && peer.writer !== undefined) return endNow(peer.room, reason, peer.writer)
    track(leaveControl(deps.db, peer, date))
    if (!peer.room.peers.size) closeRoom(peer.room)
  }
  /** Ends one socket. */
  const drop = (peer: Peer, code: number, reason: LiveEnd = 'owner'): void => {
    if (!peer.room.peers.has(peer)) return
    peer.room.peers.delete(peer)
    clearTimeout(peer.authTimer)
    peer.transport.close(code)
    departed(peer, reason)
  }
  const closeRoom = (room: Room) => {
    reports.remove(room)
    room.stopLink?.()
    room.stopSession?.()
    clearTimeout(room.expire)
    if (rooms.get(room.id) === room) rooms.delete(room.id)
  }

  /**
   * A watch of the room has failed for good: nothing it would have said can be relied on any more. An instance that
   * holds the writer ends its session. One that holds only readers ends nothing: the session is another instance's to
   * write, and this instance's watch failing is no word against it. Its readers only lose this instance.
   */
  const lost = (room: Room, what: string) => (error: unknown) => {
    console.error(`live watch of the ${what} lost`, faultText(error))
    if (!room.peers.size) return closeRoom(room)
    const writer = [...room.peers].find((peer) => peer.role === 'writer' && peer.writer !== undefined)
    endNow(room, 'fault', writer?.writer, writer !== undefined)
  }

  const roomFor = (id: string): Room => {
    const found = rooms.get(id)
    if (found) return found
    let sawLink = () => {}
    const linkSeen = new Promise<void>((resolve) => {
      sawLink = resolve
    })
    const room: Room = { id, peers: new Set(), link: null, session: null, linkVersion: '', linkSeen, sawLink, verifiedAt: 0 }
    rooms.set(id, room)
    // Both watches deliver whole documents, so neither can be asked for a few fields: the session document is kept small.
    room.stopLink = deps.linkDb.watch('shares', id, (data, version) => onLink(linking, room, data, version), lost(room, 'link'))
    let lastVersion = ''
    room.stopSession = deps.db.watch(LIVE_COLLECTION, id, (data, version) => {
      if (version && version < lastVersion) return
      if (version) lastVersion = version
      track(onSession(room, sessionOf(data)).catch(fault))
    }, lost(room, 'session'))
    return room
  }

  /**
   * Ends the session for every socket in the room, and writes the end where it is still running. Whoever gets there
   * first ends it. The session is named by the writer's key where one is given or held in the room, which needs no
   * session the watch has told the room of; otherwise by the id of the session the watch did tell of. With `writeEnd`
   * false nothing is written: where the end is already in the store, made under its own condition, or where this
   * instance's trouble is no word against a session another instance writes.
   */
  const finish = async (room: Room, reason: LiveEnd, writerKey?: string, writeEnd = true): Promise<void> => {
    const heldKey = writerKey ?? [...room.peers].find((peer) => peer.role === 'writer' && peer.writer !== undefined)?.writer
    if (room.finishing) {
      // The room has been ended by another path. A writer's key named now may belong to a session that path could not
      // see, made after it began: that session is ended here, and an end already written is left as it is.
      if (writeEnd && writerKey !== undefined) await track(endSession(deps.db, room.id, { writer: writerKey }, reason, date()).catch(fault))
      return
    }
    room.finishing = reason
    counts.ended++
    const session = room.session
    const match = heldKey !== undefined ? { writer: heldKey } : session && !session.end ? { id: session.id } : undefined
    if (writeEnd && match) {
      const ending = track(endSession(deps.db, room.id, match, reason, date()).catch(fault))
      // A normal end confirms cleanup before restart. A store fault must never delay disconnection.
      if (reason !== 'fault') await ending
    }
    for (const peer of [...room.peers]) {
      // A socket still signing in is told nothing and left where it is: it has not proved who it is, and what the link
      // came to is not for it. Its own admission answers by its own read, to a signed-in socket.
      if (!peer.who) continue
      room.peers.delete(peer)
      clearTimeout(peer.authTimer)
      // A reader let go gives back what it held, by its key: only where the session, as it is now, still says it holds it.
      if (peer.role === 'reader') track(leaveControl(deps.db, peer, date))
      say(peer, { type: 'ended', reason })
      peer.transport.close(LIVE_CLOSE.ended)
    }
    closeRoom(room)
  }

  /** Ends the room from a path that cannot await it. */
  const endNow = (room: Room, reason: LiveEnd, writerKey?: string, writeEnd = true): void => {
    finish(room, reason, writerKey, writeEnd).catch(fault)
  }

  /**
   * Ends a session whose lease has run out, only where it has run out still. The end is written under that condition,
   * in the store, so a renewal that landed meanwhile is not undone on the word of what this instance last heard; where
   * it has been renewed, nothing is ended and this instance waits to hear that.
   */
  const expireLease = async (room: Room): Promise<boolean> => {
    const ended = await track(endSession(deps.db, room.id, { leaseOut: true }, 'lease', date()).catch((error: unknown) => {
      fault(error)
      return false
    }))
    if (ended) await finish(room, 'lease', undefined, false)
    return ended
  }

  /** What the link side of the sessions works with. */
  const linking: Linking = { deps, now, date, rooms, timing, counts, say, drop, closeRoom, endNow }

  /** The session changed: ended, run out, or one frame further. */
  const onSession = async (room: Room, session: LiveSession | null): Promise<void> => {
    const before = room.session
    room.session = session
    if (!room.peers.size || room.finishing) return
    // The room's first word of the session is a moment to ask every socket again who may open the link: a start that
    // was answered while the link changed, or a reader let in against a delivery since, is caught here if not before.
    recheck(linking, room)
    if (room.finishing) return
    const bound = [...room.peers].some((peer) => peer.who && peer.session !== '' && (session === null || peer.session === session.id))
    // No document yet is no session yet. One that was there and is gone, or one that ended, matters only to the
    // sockets bound to it: a socket still signing in is making a session of its own.
    if (!session) return before && before.id && bound ? finish(room, 'link') : undefined
    if (!bound) return
    if (session.end !== undefined) return finish(room, session.end)
    if (session.expiresAt.getTime() <= now()) {
      // The writer's instance stopped renewing the lease, as a crash leaves it, or has renewed it since this was heard.
      return void (await expireLease(room))
    }
    // Who holds control, as the document now has it, is applied to every socket before anything is sent: a socket made
    // the writer is set to write on from here, and one that stopped holding it is caught up like a reader, from where its
    // own frames stopped. A socket that holds control is sent nothing back of what it keeps.
    await reconcileControl(controlHost, room, session)
    if (room.finishing || room.session !== session) return
    askControllerForSnapshot(room, session, say, counts)
    for (const peer of [...room.peers]) {
      // A socket still signing in is bound by its own admission, which has the session as it read it.
      if (!peer.who) continue
      if (peer.session !== session.id) {
        say(peer, { type: 'ended', reason: 'owner' })
        drop(peer, LIVE_CLOSE.ended)
      } else if (!holdsControl(peer)) await catchUp(catchUpHost, room, peer, session)
    }
  }

  const catchUpHost: CatchUpHost = { deps, now, counts, timing, say, drop, revalidate: (room) => track(revalidate(linking, room)) }
  const controlHost: ControlHost = { ...catchUpHost, date }
  const frameHost: FrameHost = { ...controlHost, track, finish }

  const hub: Admitting = {
    deps, now, counts, timing, say, drop, endWith: endNow,
    recheck: (room) => recheck(linking, room),
    sawLinkRead: (room, record, version, started) => sawLinkRead(linking, room, record, version, started),
    mayStay: (peer) => mayStay(catchUpHost, peer),
    catchUp: (room, peer, session) => track(catchUp(catchUpHost, room, peer, session)),
    admitted: (peer, session) => admitted(controlHost, peer, session),
  }

  const onMessage = (peer: Peer, text: string): void => {
    if (closed) return // close() owns the final message and the stored shutdown reason.
    const parsed = parseMessage(text)
    if (!parsed.ok) return peer.who ? say(peer, { type: 'refused', reason: 'shape' }) : drop(peer, LIVE_CLOSE.unauthorized)
    const message = parsed.message
    if (!peer.who) {
      // One sign-in at a time: a message before the one under way is answered is out of turn, whatever it says.
      if (peer.admitting) return drop(peer, LIVE_CLOSE.refused)
      if (message.type === 'start' || message.type === 'join') {
        // A socket opened before a previous session ended can still sign into the current room.
        if (peer.room.finishing && peer.room.peers.delete(peer)) {
          peer.room = roomFor(peer.room.id)
          peer.room.peers.add(peer)
        }
        peer.admitting = true
        const settled = () => {
          peer.admitting = false
        }
        // A fault is passed on, not swallowed: left to sit, the socket would only be closed by the sign-in running out.
        // It is closed now with a word for it, and whatever the admission made is undone first.
        const failed = (error: unknown) => {
          settled()
          fault(error)
          drop(peer, LIVE_CLOSE.unavailable)
        }
        const admission = message.type === 'start' ? admitStart(hub, peer, message) : admitJoin(hub, peer, message)
        return void track(admission.then(settled, failed).catch(fault))
      }
      return drop(peer, LIVE_CLOSE.unauthorized)
    }
    if (message.type === 'renew') return void track(renew(hub, peer, message.token).catch(fault))
    // A frame is the owner's, or a reader's that has held control; from any other reader it is out of turn, as before.
    if (message.type === 'frame') return peer.role === 'writer' || peer.heldControl ? keepFrame(frameHost, peer, message) : drop(peer, LIVE_CLOSE.forbidden)
    if (message.type === 'end') return peer.role === 'writer' ? endNow(peer.room, 'owner', peer.writer) : drop(peer, LIVE_CLOSE.refused)
    if (isControlMessage(message)) return void track(onControlMessage(controlHost, peer, message).catch(fault))
    return drop(peer, LIVE_CLOSE.refused)
  }

  /** The socket is gone: what that means for the room is `departed`'s, with the shutdown its own reason. */
  const gone = (peer: Peer): void => {
    sockets.delete(peer)
    clearTimeout(peer.authTimer)
    if (!peer.room.peers.delete(peer)) return
    departed(peer, closed ? 'shutdown' : 'owner')
  }
  const upgrade: LiveSessions['upgrade'] = (req, socket, head) => {
    try {
      const id = PATH.exec(new URL(req.url ?? '/', 'http://share.invalid').pathname)?.[1]
      if (!id) return refuseUpgrade(socket, 404)
      const origin = req.headers.origin
      if (!origin || !deps.allowedOrigins.split(',').some((one) => one.trim() === origin)) return refuseUpgrade(socket, 403)
      if (sockets.size >= SOCKET_LIMIT || closed) return refuseUpgrade(socket, 503)
      // Track the peer before processing any frames sent with the handshake, including an immediate close.
      const room = roomFor(id)
      const peer: Peer = {
        id: crypto.randomUUID(), key: crypto.randomUUID(), transport: NO_TRANSPORT, room, role: 'signing-in', session: '', admittedLink: '', writtenN: 0, writtenBaseN: 0,
        writing: Promise.resolve(), sentN: 0, syncing: Promise.resolve(), admitting: false, renewWindow: 0, renews: 0,
      }
      sockets.add(peer)
      room.peers.add(peer)
      const transport = upgradeWebSocket(req, socket, head, { onMessage: (text) => onMessage(peer, text), onClose: () => gone(peer) }, {
        maxPayload: LIVE_LIMITS.wireBytes, maxFragments: LIVE_LIMITS.fragments, pingMs: timing.pingMs, idleMs: timing.idleMs, closeGraceMs: timing.closeGraceMs,
      })
      if (typeof transport === 'number') {
        room.peers.delete(peer)
        sockets.delete(peer)
        if (!room.peers.size) closeRoom(room)
        return refuseUpgrade(socket, transport)
      }
      peer.transport = transport
      // A first frame that came with the handshake was read by now, and may have ended this socket already.
      if (!room.peers.has(peer)) return transport.destroy()
      peer.authTimer = setTimeout(() => drop(peer, LIVE_CLOSE.unauthorized), timing.authMs)
      peer.authTimer.unref()
    } catch (error) {
      fault(error)
      socket.destroy()
    }
  }
  const reports = viewerReports(catchUpHost, track)
  let sweeping: Promise<void> | undefined
  const sweep = (): Promise<void> => {
    const run: Promise<void> = sweepRooms({ deps, now, date, rooms, timing, say, drop, closeRoom, finish, expireLease, revalidate: (room) => track(revalidate(linking, room)) }).finally(() => {
      if (!closed) for (const room of rooms.values()) reports.update(room)
      if (sweeping === run) sweeping = undefined
    })
    sweeping = run
    return run
  }

  return {
    upgrade,
    sweep,
    async close() {
      closed = true
      clearInterval(interval)
      // An unsigned socket can outlive its room while waiting to join the next session.
      for (const peer of sockets) {
        if (!peer.who) drop(peer, 1001)
      }
      // A sweep already under way finishes against a store that is still there.
      if (sweeping) await sweeping.catch(() => {})
      for (const room of [...rooms.values()]) {
        // Marked first, so that the watch's echo of the end written below starts nothing that would outlive this stop.
        room.finishing = 'shutdown'
        // Only a session this instance writes is ended by its stopping. Readers alone are told and let go: the session
        // they were reading is another instance's, and goes on there.
        const writer = [...room.peers].find((peer) => peer.role === 'writer' && peer.writer !== undefined)
        if (writer) await track(endSession(deps.db, room.id, { writer: writer.writer }, 'shutdown', date()).catch(fault))
        for (const peer of [...room.peers]) {
          room.peers.delete(peer)
          if (peer.role === 'reader') track(leaveControl(deps.db, peer, date))
          say(peer, { type: 'ended', reason: 'shutdown' })
          peer.transport.close(1001, 'shutdown')
        }
        closeRoom(room)
      }
      // What the rooms started against the store is given its moment to finish, within a bound: no client is pulled out
      // from under a write, which the store would otherwise answer with a fault nobody holds.
      let timer: NodeJS.Timeout | undefined
      await Promise.race([
        Promise.allSettled([...inFlight]),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timing.linkReadMs)
          timer.unref()
        }),
      ])
      clearTimeout(timer)
    },
    status: (record) => liveStatus(deps.db, record, date),
    sockets: () => sockets.size,
    size: () => [...rooms.values()].reduce((sum, room) => sum + room.peers.size, 0),
    counts: () => ({ ...counts }),
  }
}
