import { LIVE_AUTH_SECONDS, LIVE_CLOSE, LIVE_LIMITS, type LiveEnd, type LiveJoin, type LiveServerMessage, type LiveStart } from '../../../src/io/liveSession.ts'
import { faultText, isAcceptedSignIn, type Who } from '../http.ts'
import type { ShareRecord, ShareStore } from '../records.ts'
import { matchesTeam, mayOpen, signInIsFresh } from '../routes/reader.ts'
import { isSameLink } from '../shareDocs.ts'
import type { LiveDb } from './liveDb.ts'
import { FrameRate } from './liveRules.ts'
import { endSession, isRunning, readSession, startSession, type LiveSession } from './liveRecords.ts'
import type { LiveTransport } from './ws.ts'

/*
 * What a socket is to the live sessions, and how it is let in. A socket signs in with its first message: `start`, which
 * only the link's owner may send and which makes it the writer of the session, or `join`, with which a reader opts in.
 * Every check is made as the team routes make it, against the link as it is now and read without its diagram: the
 * sign-in verifies and is fresh, the link is there, is a team link, has not expired and is the one the socket named,
 * the account belongs to it, and may open it. Only the close code tells which of these failed.
 *
 * An admission takes reads, and the socket can go, or be closed, or the link can change meanwhile. So after every wait
 * the admission looks again: a socket that is gone is left alone, a session whose writer went before it was answered
 * is ended at once, a start reads the link once more after its session is made and ends it unless the owner still holds
 * the link, and a reader is asked once more who may open the link before anything is sent to it.
 *
 * Reads and watches are reconciled by age, not by trust. A read is taken to be the newest word on the link until the
 * link's watch delivers after that read began; what the watch said before is older than the read and cannot overrule
 * it, so a reader newly invited is not refused on a stale delivery. What it says after is newer, and a revocation in it
 * always wins. Before the first read, the admission waits a moment for the watch's first delivery, so that a delivery
 * arriving during the read is a change and not the state the read already saw.
 */

export type LiveTiming = {
  authMs: number
  sweepMs: number
  pingMs: number
  idleMs: number
  closeGraceMs: number
  /** How long a start or a join waits for the link's watch to deliver at all before it goes by its read alone. */
  linkWaitMs: number
}

export const TIMING: LiveTiming = { authMs: LIVE_AUTH_SECONDS * 1000, sweepMs: 5000, pingMs: 20_000, idleMs: 60_000, closeGraceMs: 1000, linkWaitMs: 2000 }
export const LEASE_MS = LIVE_LIMITS.leaseSeconds * 1000
/** A renew asks Firebase about the token, so a socket may ask only so often. */
const RENEW_WINDOW_MS = 5000
const RENEW_PER_WINDOW = 5
const fault = (error: unknown) => console.error('live session fault', faultText(error))
/** What a peer holds until its handshake is done: a socket that is not there yet says nothing. */
export const NO_TRANSPORT: LiveTransport = { send: () => {}, close: () => {}, destroy: () => {}, pending: () => 0 }

export type Peer = {
  id: string
  transport: LiveTransport
  room: Room
  role: 'signing-in' | 'writer' | 'reader'
  /** The link as it was when the socket signed in: a link made again under the id is another one. */
  link?: ShareRecord
  who?: Who
  session: string
  /** How many times the link's watch had delivered when the read that let this socket in began: a delivery up to it is older than that read. */
  admittedLink: number
  /** The writer alone: the key it writes with, and the last numbers it had kept. */
  writer?: string
  writtenN: number
  writtenBaseN: number
  rate?: FrameRate
  writing: Promise<unknown>
  /** A reader: the number of the last frame sent to it, and the catch-up under way, one at a time. */
  sentN: number
  syncing: Promise<unknown>
  /** One sign-in at a time: a message before the one under way is answered is out of turn. */
  admitting: boolean
  /** When the sign-in runs out, in milliseconds, and when a fresh one was asked for. */
  tokenExp?: number
  renewAt?: number
  renewWindow: number
  renews: number
  authTimer?: NodeJS.Timeout
  /** Whether this socket is in the count of open sockets, so it leaves it once. */
  counted: boolean
}

export type Room = {
  id: string
  peers: Set<Peer>
  /** The link and the session as their watches last saw them. */
  link: ShareRecord | null
  session: LiveSession | null
  /** How many times the link's watch has delivered, and the promise that resolves when first it does. */
  linkSeq: number
  linkSeen: Promise<void>
  sawLink: () => void
  /** The snapshot as last read, once per snapshot per instance. */
  base?: { n: number; diagram: unknown }
  askedFor?: number
  finishing?: LiveEnd
  stopLink?: () => void
  stopSession?: () => void
  expire?: NodeJS.Timeout
}

export type LiveDeps = {
  /** Where sessions are kept: a store of their own, never the one the links, their history and their backups are in. */
  db: LiveDb
  /** Where the links are, watched for who may open them now. A watch delivers the whole link document, on each change of it. */
  linkDb: LiveDb
  records: ShareStore
  /** Who a Firebase ID token is for, or nothing when it does not verify. */
  verifyFirebase: (token: string) => Promise<Who | null>
  /** The pages that may open a socket, one origin each, separated by commas. A socket has no CORS: this is the whole of it. */
  allowedOrigins: string
  now?: () => number
  timing?: Partial<LiveTiming>
}

export type LiveCounts = { started: number; joined: number; frames: number; snapshotsRead: number; asked: number; ended: number }

/** What the sessions give the admission to work with: the database, the clock, and the hub's own words and endings. */
export type Admitting = {
  deps: LiveDeps
  now: () => number
  counts: LiveCounts
  timing: LiveTiming
  say(peer: Peer, message: LiveServerMessage): void
  drop(peer: Peer, code: number): void
  /** Ends the room's session and every socket in it, by the writer's key where one is named: for a start the link will not have. */
  endWith(room: Room, reason: LiveEnd, writerKey?: string): void
  /** Whether the socket may still be here, against the link as its watch last saw it: newer than any read. */
  mayStay(peer: Peer): boolean
  /** Checks every socket in the room against the link as it is now. */
  recheck(room: Room): void
  /** Brings a reader up to a session, one catch-up at a time. */
  catchUp(room: Room, peer: Peer, session: LiveSession): Promise<void>
}

/** Who the token is for, or the code to close the socket with. */
export async function signedIn(deps: LiveDeps, token: string): Promise<Who | number> {
  let who: Who | null = null
  try {
    who = await deps.verifyFirebase(token)
  } catch (error) {
    fault(error)
  }
  if (!who || !isAcceptedSignIn(who) || who.needsSession) return LIVE_CLOSE.unauthorized
  return who
}

/** The team link the socket was opened for, read without its diagram, or the code to close with. */
export async function linkOf(deps: LiveDeps, now: () => number, id: string, who: Who, linkMadeAt: string): Promise<ShareRecord | number> {
  const record = await deps.records.get(id, 'summary')
  if (!record || record.mode !== 'team' || record.expiresAt.getTime() <= now()) return LIVE_CLOSE.unknown
  if (!signInIsFresh(who, now())) return LIVE_CLOSE.unauthorized
  // The time the link was made names the exact link, as every change to a link does: one made again under the id is another.
  if (Date.parse(linkMadeAt) !== record.createdAt.getTime()) return LIVE_CLOSE.unknown
  if (!matchesTeam(record, who, now())) return LIVE_CLOSE.forbidden
  return record
}

/** Binds the socket to the link as read and to its session. `readBefore` is the watch count when that read began. */
const admit = (peer: Peer, who: Who, record: ShareRecord, session: string, readBefore: number): void => {
  clearTimeout(peer.authTimer)
  peer.authTimer = undefined
  peer.who = who
  peer.link = record
  peer.session = session
  peer.admittedLink = readBefore
  peer.tokenExp = who.tokenExp === undefined ? undefined : who.tokenExp * 1000
}

/** Waits for the link's watch to deliver at all, so a read is never set against a state older than itself; not for longer than the service can wait. */
async function linkSettled(room: Room, timing: LiveTiming): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timing.linkWaitMs)
    timer.unref()
  })
  await Promise.race([room.linkSeen, late])
  clearTimeout(timer)
}

/** The owner begins the session of the link: no other writer may hold one that is running. */
export async function admitStart(hub: Admitting, peer: Peer, message: LiveStart): Promise<void> {
  const { deps, now } = hub
  const room = peer.room
  const held = () => room.peers.has(peer)
  const who = await signedIn(deps, message.token)
  if (!held()) return
  if (typeof who === 'number') return hub.drop(peer, who)
  await linkSettled(room, hub.timing)
  if (!held()) return
  const record = await linkOf(deps, now, room.id, who, message.linkMadeAt)
  if (!held()) return
  if (typeof record === 'number') return hub.drop(peer, record)
  if (record.ownerUid !== who.uid || !(await mayOpen(deps.records, record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if (!held()) return
  const writer = crypto.randomUUID()
  const started = await startSession(deps.db, room.id, record.createdAt, who.uid, writer, new Date(now()), LEASE_MS)
  if (started === 'taken') return hub.drop(peer, LIVE_CLOSE.taken)
  // The session is made, and the watch may not tell the room of it for a while. From here every way out ends it by its
  // writer's key, which needs no session the room knows of, so it is never left held against the owner until its lease
  // runs out. A fault after this point is passed on, not swallowed: the socket is closed with a word for it.
  // A socket that is gone is not in its room any more, and the room may have been ended without it, by the watch of
  // the link: so its session is ended in the store directly, where it does not matter what became of the room.
  // The reason is the room's where it has one: the watch of the link ended it for a reason that is the session's too.
  const undo = () => endSession(deps.db, room.id, { writer }, room.finishing ?? 'owner', new Date(now())).catch(fault)
  try {
    if (!held()) return void (await undo())
    // The link is read once more: it can have changed hands, or stopped, while the session was being made.
    const againBefore = room.linkSeq
    const again = await linkOf(deps, now, room.id, who, message.linkMadeAt)
    if (!held()) return void (await undo())
    if (typeof again === 'number') return hub.endWith(room, 'link', writer)
    if (again.ownerUid !== who.uid || !(await mayOpen(deps.records, again, who, now()))) return hub.endWith(room, 'access', writer)
    if (!held()) return void (await undo())
    admit(peer, who, again, started.id, againBefore)
    peer.role = 'writer'
    peer.writer = writer
    peer.rate = new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst)
    // A change the watch has delivered since even that read began is newer than it, and counts at once.
    if (!hub.mayStay(peer)) return hub.endWith(room, isSameLink(room.link!, again) ? 'access' : 'link', writer)
    hub.counts.started++
    hub.say(peer, { type: 'started', session: started.id })
  } catch (error) {
    await undo()
    throw error
  }
}

/** A reader opts in to the session running on the link, and is brought up to it at once. */
export async function admitJoin(hub: Admitting, peer: Peer, message: LiveJoin): Promise<void> {
  const { deps, now } = hub
  const held = () => peer.room.peers.has(peer)
  const room = peer.room
  const who = await signedIn(deps, message.token)
  if (!held()) return
  if (typeof who === 'number') return hub.drop(peer, who)
  await linkSettled(room, hub.timing)
  if (!held()) return
  let record = await linkOf(deps, now, room.id, who, message.linkMadeAt)
  if (!held()) return
  if (typeof record === 'number') return hub.drop(peer, record)
  if (!(await mayOpen(deps.records, record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if (!held()) return
  if ([...room.peers].filter((one) => one.role === 'reader').length >= LIVE_LIMITS.readers) return hub.drop(peer, LIVE_CLOSE.refused)
  const session = await readSession(deps.db, room.id)
  if (!held()) return
  if (!session || !isRunning(session, new Date(now())) || session.linkMadeAt.getTime() !== record.createdAt.getTime() || session.ownerUid !== record.ownerUid || (message.session !== undefined && message.session !== session.id)) {
    return hub.drop(peer, LIVE_CLOSE.unknown)
  }
  // The join has taken reads, and the link can have changed meanwhile: who may open it is read once more, now, and
  // nothing is sent until it says so. The watch counts only from that read on: a removal it delivers while the read is
  // in flight, or after, is newer than the read and wins over a grant the read holds; a delivery from before is older
  // than the read, and cannot refuse a reader the read has just let in.
  const againBefore = room.linkSeq
  record = await linkOf(deps, now, room.id, who, message.linkMadeAt)
  if (!held()) return
  if (typeof record === 'number') return hub.drop(peer, record)
  if (!(await mayOpen(deps.records, record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if (!held()) return
  admit(peer, who, record, session.id, againBefore)
  if (!hub.mayStay(peer)) return hub.drop(peer, LIVE_CLOSE.forbidden)
  peer.role = 'reader'
  hub.counts.joined++
  hub.say(peer, { type: 'joined', session: session.id, n: session.n })
  // The snapshot came with the read at the join: no second read for the first one.
  if (session.base) room.base = session.base
  await hub.catchUp(room, peer, session)
  // Then whatever the watch saw since that read, so the reader is where the session is and not where it was.
  if (room.peers.has(peer) && room.session && room.session.id === session.id) await hub.catchUp(room, peer, room.session)
}

/** Answers a renew with a fresh sign-in from the same account. The link is checked again, as at a join. */
export async function renew(hub: Admitting, peer: Peer, token: string): Promise<void> {
  const at = hub.now()
  if (at - peer.renewWindow >= RENEW_WINDOW_MS) {
    peer.renewWindow = at
    peer.renews = 0
  }
  if (++peer.renews > RENEW_PER_WINDOW) return hub.drop(peer, LIVE_CLOSE.refused)
  const who = await signedIn(hub.deps, token)
  if (!peer.room.peers.has(peer)) return
  if (typeof who === 'number') return hub.drop(peer, who)
  // Another account on the same socket is not a renew.
  if (who.uid !== peer.who?.uid) return hub.drop(peer, LIVE_CLOSE.unauthorized)
  peer.who = who
  peer.tokenExp = who.tokenExp === undefined ? undefined : who.tokenExp * 1000
  peer.renewAt = undefined
  hub.recheck(peer.room)
}
