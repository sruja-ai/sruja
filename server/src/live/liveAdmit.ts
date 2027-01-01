import { LIVE_AUTH_SECONDS, LIVE_CLOSE, LIVE_LIMITS, type LiveEnd, type LiveJoin, type LiveServerMessage, type LiveStart } from '../../../src/io/liveSession.ts'
import { faultText, isAcceptedSignIn, type Who } from '../http.ts'
import type { ShareRecord, ShareStore } from '../records.ts'
import { matchesTeam, mayOpen, signInIsFresh } from '../routes/reader.ts'
import { isSameLink } from '../shareDocs.ts'
import type { LiveDb } from './liveDb.ts'
import { FrameRate } from './liveRules.ts'
import { currentSession, endSession, isRunning, readLink, readSession, startSession, type LiveBase, type LiveSession } from './liveRecords.ts'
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
 * Reads and watches are reconciled by the store's own version of the link, never by which arrived first. Every read
 * and every delivery carries the version it saw. A socket keeps the version of the read that let it in, and a delivery
 * is applied to it only where that version is newer: one held up on the way, older than the read, cannot refuse a
 * reader the read has just let in, while a revocation written after the read always wins. The room keeps the newest
 * version it has seen from either side and ignores anything older.
 *
 * A watch can also stall without a word. So a socket is not admitted until the link's watch has delivered at all, within
 * a bound, and the room's word on the link is read again by the sweep every so often, to be told what the watch may have
 * failed to say.
 */

export type LiveTiming = {
  authMs: number
  sweepMs: number
  pingMs: number
  idleMs: number
  closeGraceMs: number
  /** How long a start or a join waits for the link's watch to deliver at all. Past it the socket is closed, not admitted on a read alone. */
  linkWaitMs: number
  /** How long a room's word on the link may stand before the sweep reads it again for everyone in the room: the most a revocation the watch failed to say can go unnoticed. */
  linkFreshMs: number
  /** How long that read may take. Past it the room cannot vouch for anyone in it, and is ended. */
  linkReadMs: number
}

/** Maximum delay between a revocation and closing a reader when the link watch goes silent. */
export const linkFreshBoundMs = (timing: LiveTiming): number => timing.linkFreshMs + timing.sweepMs + timing.linkReadMs

export const TIMING: LiveTiming = { authMs: LIVE_AUTH_SECONDS * 1000, sweepMs: 5000, pingMs: 20_000, idleMs: 60_000, closeGraceMs: 1000, linkWaitMs: 2000, linkFreshMs: 30_000, linkReadMs: 5000 }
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
  showName?: boolean
  session: string
  /** The version of the link that the read letting this socket in saw: a delivery no newer than it says nothing that read did not. */
  admittedLink: string
  /** The writer alone: the key it writes with, and the last numbers it had kept. */
  writer?: string
  /** This socket's own key, made by the service: a grant of control is bound to it, and to no other socket of the same account. */
  key: string
  /** The generation of control this socket holds, while it holds control: the owner's from its `start`, a reader's from its grant. */
  controlG?: number
  /** This reader has held control in the session: a frame from it after that is refused, where one from a reader that never did closes the socket. */
  heldControl?: boolean
  /** This reader's request waiting for the owner, and when it runs out, in milliseconds. */
  requestId?: string
  requestExpiresAt?: number
  /** What this socket was last told of control: the generation, and the requests waiting, so each is sent once until it changes. */
  toldG?: number
  toldRequests?: string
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
}

/** Whether this socket holds control of the drawing now, as the room last heard: the generation it holds is the session's. */
export const holdsControl = (peer: Peer): boolean => peer.controlG !== undefined

export type Room = {
  id: string
  peers: Set<Peer>
  /** The link as its newest known version has it, from a delivery or a read, and the session as its watch last saw it. */
  link: ShareRecord | null
  session: LiveSession | null
  /** The newest version of the link the room has seen, from either side, and the promise that resolves when the watch first delivers. */
  linkVersion: string
  linkSeen: Promise<void>
  sawLink: () => void
  /** Start time of the last successful independent access read. */
  verifiedAt: number
  /** The in-flight link revalidation read, if any, so concurrent callers share one read. */
  revalidating?: Promise<void>
  /** The snapshot as last read, once per snapshot per instance. */
  base?: LiveBase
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
  /** Whether the owner may let one reader write for a while (`LIVE_CONTROL`). Off, the owner alone writes and nothing is said of control to any socket. */
  control?: boolean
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
  /** Tells the room what a read of the link saw, with its version: the room keeps the newest it knows, and checks everyone in it against it. */
  sawLinkRead(room: Room, record: ShareRecord | null, version: string, started: number): void
  /** Whether the socket may still be here, against the link as its watch last saw it: newer than any read. */
  mayStay(peer: Peer): boolean
  /** Checks every socket in the room against the link as it is now. */
  recheck(room: Room): void
  /** Brings a reader up to a session, one catch-up at a time. */
  catchUp(room: Room, peer: Peer, session: LiveSession): Promise<void>
  /** Tells a socket just admitted who controls the session, and the owner what waits, by the session as the admission read it: the watch may not have spoken of it yet. */
  admitted(peer: Peer, session: LiveSession): void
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

/** Binds the socket to the link as read, to its session, and to the version of the link that read saw. */
const admit = (peer: Peer, who: Who, record: ShareRecord, session: string, version: string): void => {
  clearTimeout(peer.authTimer)
  peer.authTimer = undefined
  peer.who = who
  peer.link = record
  peer.session = session
  peer.admittedLink = version
  peer.tokenExp = who.tokenExp === undefined ? undefined : who.tokenExp * 1000
}

/**
 * Waits for the link's watch to deliver at all, and says whether it did. A socket is not admitted until then: nothing
 * about the link could be checked against the watch, and a watch that has not spoken may be one that never will.
 */
async function linkSettled(room: Room, timing: LiveTiming): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timing.linkWaitMs)
    timer.unref()
  })
  const spoken = await Promise.race([room.linkSeen.then(() => true), late])
  clearTimeout(timer)
  return spoken
}

/** What a read of the link for a socket came to: the link and its version, or the code to close the socket with. */
type LinkFor = { record: ShareRecord; version: string } | number

/**
 * Reads the link for a socket and tells its room, which is the newest word on the link there until more is delivered.
 * Then the checks every admission makes, answered with the code to close the socket with where one fails.
 */
async function linkFor(hub: Admitting, room: Room, who: Who, linkMadeAt: string): Promise<LinkFor> {
  const started = hub.now()
  const { record, version } = await readLink(hub.deps.linkDb, room.id)
  hub.sawLinkRead(room, record, version, started)
  if (!record || record.mode !== 'team' || record.expiresAt.getTime() <= hub.now()) return LIVE_CLOSE.unknown
  if (!signInIsFresh(who, hub.now())) return LIVE_CLOSE.unauthorized
  // The time the link was made names the exact link, as every change to a link does: one made again under the id is another.
  if (Date.parse(linkMadeAt) !== record.createdAt.getTime()) return LIVE_CLOSE.unknown
  if (!matchesTeam(record, who, hub.now())) return LIVE_CLOSE.forbidden
  return { record, version }
}

/** The owner begins the session of the link: no other writer may hold one that is running. */
export async function admitStart(hub: Admitting, peer: Peer, message: LiveStart): Promise<void> {
  const { deps, now } = hub
  const room = peer.room
  const held = () => room.peers.has(peer)
  const who = await signedIn(deps, message.token)
  if (!held()) return
  if (typeof who === 'number') return hub.drop(peer, who)
  if (!(await linkSettled(room, hub.timing))) return hub.drop(peer, LIVE_CLOSE.unavailable)
  if (!held()) return
  const first = await linkFor(hub, room, who, message.linkMadeAt)
  if (!held()) return
  if (typeof first === 'number') return hub.drop(peer, first)
  if (first.record.ownerUid !== who.uid || !(await mayOpen(deps.records, first.record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if (!held()) return
  if (room.finishing !== undefined) return hub.drop(peer, LIVE_CLOSE.unavailable)
  const writer = crypto.randomUUID()
  // Every way out from the moment the session is made ends it by its writer's key, which names that session and no
  // other, and needs no session the room has heard of. A start whose answer is lost may have landed all the same.
  const undo = () => endSession(deps.db, room.id, { writer }, room.finishing ?? 'owner', new Date(now())).catch(fault)
  try {
    const started = await startSession(deps.db, room.id, first.record.createdAt, who.uid, writer, new Date(now()), LEASE_MS)
    if (started === 'taken') return hub.drop(peer, LIVE_CLOSE.taken)
    if (!held()) return void (await undo())
    // The link is read once more: it can have changed hands, or stopped, while the session was being made.
    const again = await linkFor(hub, room, who, message.linkMadeAt)
    if (!held()) return void (await undo())
    // Refused before it was admitted, the socket is closed with the refusal, as any admission is, and told nothing else.
    if (typeof again === 'number') {
      hub.endWith(room, again === LIVE_CLOSE.unknown ? 'link' : 'access', writer)
      return hub.drop(peer, again)
    }
    if (again.record.ownerUid !== who.uid || !(await mayOpen(deps.records, again.record, who, now()))) {
      hub.endWith(room, 'access', writer)
      return hub.drop(peer, LIVE_CLOSE.forbidden)
    }
    if (!held()) return void (await undo())
    if (room.finishing !== undefined) {
      await undo()
      return hub.drop(peer, LIVE_CLOSE.unavailable)
    }
    admit(peer, who, again.record, started.id, again.version)
    peer.role = 'writer'
    peer.writer = writer
    peer.rate = new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst)
    // A change the watch has delivered since even that read is newer than it, and counts at once.
    if (!hub.mayStay(peer)) {
      const code = room.link !== null && isSameLink(room.link, again.record) ? LIVE_CLOSE.forbidden : LIVE_CLOSE.unknown
      // Still before `started`: close with the admission refusal and no `ended` frame.
      peer.who = undefined
      peer.role = 'signing-in'
      peer.writer = undefined
      hub.endWith(room, code === LIVE_CLOSE.unknown ? 'link' : 'access', writer)
      return hub.drop(peer, code)
    }
    hub.counts.started++
    hub.say(peer, { type: 'started', session: started.id })
    hub.admitted(peer, started)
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
  if (!(await linkSettled(room, hub.timing))) return hub.drop(peer, LIVE_CLOSE.unavailable)
  if (!held()) return
  const first = await linkFor(hub, room, who, message.linkMadeAt)
  if (!held()) return
  if (typeof first === 'number') return hub.drop(peer, first)
  if (!(await mayOpen(deps.records, first.record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if (!held()) return
  const observed = room.session
  const session = await readSession(deps.db, room.id)
  if (!held()) return
  if (!session || !isRunning(session, new Date(now())) || session.linkMadeAt.getTime() !== first.record.createdAt.getTime() || session.ownerUid !== first.record.ownerUid || (message.session !== undefined && message.session !== session.id)) {
    return hub.drop(peer, LIVE_CLOSE.unknown)
  }
  // The join has taken reads, and the link can have changed meanwhile: who may open it is read once more, now, and
  // nothing is sent until it says so. The socket is bound to the version of that read: a removal the watch delivers
  // in a version newer than it wins over a grant the read holds; a delivery older than it, held up on the way, says
  // nothing the read did not, and cannot refuse a reader it has just let in.
  const again = await linkFor(hub, room, who, message.linkMadeAt)
  if (!held()) return
  if (typeof again === 'number') return hub.drop(peer, again)
  if (!(await mayOpen(deps.records, again.record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if (!held()) return
  // The first read may have captured a now-deleted snapshot. Check the root
  // again, including any end or replacement observed while reads were pending.
  const latest = await currentSession(deps.db, room.id)
  if (!held()) return
  const watched = room.session
  if (!latest || latest.id !== session.id || !isRunning(latest, new Date(now())) ||
      latest.ownerUid !== again.record.ownerUid || latest.linkMadeAt.getTime() !== again.record.createdAt.getTime() ||
      (watched?.id === session.id && watched.end !== undefined) ||
      (watched !== observed && watched?.id !== session.id)) return hub.drop(peer, LIVE_CLOSE.unknown)
  // No await between counting readers and claiming a place.
  if ([...room.peers].filter((one) => one.role === 'reader').length >= LIVE_LIMITS.readers) return hub.drop(peer, LIVE_CLOSE.refused)
  if (room.finishing !== undefined) return hub.drop(peer, LIVE_CLOSE.unavailable)
  admit(peer, who, again.record, session.id, again.version)
  if (!hub.mayStay(peer)) return hub.drop(peer, LIVE_CLOSE.forbidden)
  peer.role = 'reader'
  peer.showName = message.showName === true
  hub.counts.joined++
  hub.say(peer, { type: 'joined', session: session.id, n: session.n })
  hub.admitted(peer, session)
  // The snapshot came with the read at the join: no second read for the first one.
  if (session.base) room.base = session.base
  await hub.catchUp(room, peer, session)
  if (latest.n > session.n) await hub.catchUp(room, peer, latest)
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
