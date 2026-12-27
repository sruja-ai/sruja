import { LIVE_AUTH_SECONDS, LIVE_CLOSE, LIVE_LIMITS, type LiveEnd, type LiveJoin, type LiveServerMessage, type LiveStart } from '../../../src/io/liveSession.ts'
import { faultText, isAcceptedSignIn, type Who } from '../http.ts'
import type { ShareRecord, ShareStore } from '../records.ts'
import { matchesTeam, mayOpen, signInIsFresh } from '../routes/reader.ts'
import type { LiveDb } from './liveDb.ts'
import { FrameRate } from './liveRules.ts'
import { isRunning, readSession, startSession, type LiveSession } from './liveRecords.ts'
import type { LiveTransport } from './ws.ts'

/*
 * What a socket is to the live sessions, and how it is let in. A socket signs in with its first message: `start`, which
 * only the link's owner may send and which makes it the writer of the session, or `join`, with which a reader opts in.
 * Every check is made as the team routes make it, against the link as it is now and read without its diagram: the
 * sign-in verifies and is fresh, the link is there, is a team link, has not expired and is the one the socket named,
 * the account belongs to it, and may open it. Only the close code tells which of these failed.
 */

export type LiveTiming = { authMs: number; sweepMs: number; pingMs: number; idleMs: number; closeGraceMs: number }

export const TIMING: LiveTiming = { authMs: LIVE_AUTH_SECONDS * 1000, sweepMs: 5000, pingMs: 20_000, idleMs: 60_000, closeGraceMs: 1000 }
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
  /** The writer alone: the key it writes with, and the last numbers it had kept. */
  writer?: string
  writtenN: number
  writtenBaseN: number
  rate?: FrameRate
  writing: Promise<unknown>
  /** A reader: the number of the last frame sent to it. */
  sentN: number
  /** When the sign-in runs out, in milliseconds, and when a fresh one was asked for. */
  tokenExp?: number
  renewAt?: number
  renewWindow: number
  renews: number
  authTimer?: NodeJS.Timeout
}

export type Room = {
  id: string
  peers: Set<Peer>
  /** The link and the session as their watches last saw them. */
  link: ShareRecord | null
  session: LiveSession | null
  /** The snapshot as last read, once per snapshot per instance. */
  base?: { n: number; diagram: unknown }
  askedFor?: number
  finishing?: LiveEnd
  stopLink?: () => void
  stopSession?: () => void
  expire?: NodeJS.Timeout
}

export type LiveDeps = {
  db: LiveDb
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
  say(peer: Peer, message: LiveServerMessage): void
  drop(peer: Peer, code: number): void
  recheck(room: Room): void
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

const admit = (peer: Peer, who: Who, record: ShareRecord, session: string): void => {
  clearTimeout(peer.authTimer)
  peer.authTimer = undefined
  peer.who = who
  peer.link = record
  peer.session = session
  peer.tokenExp = who.tokenExp === undefined ? undefined : who.tokenExp * 1000
}

/** The owner begins the session of the link: no other writer may hold one that is running. */
export async function admitStart(hub: Admitting, peer: Peer, message: LiveStart): Promise<void> {
  const { deps, now } = hub
  const who = await signedIn(deps, message.token)
  if (typeof who === 'number') return hub.drop(peer, who)
  const record = await linkOf(deps, now, peer.room.id, who, message.linkMadeAt)
  if (typeof record === 'number') return hub.drop(peer, record)
  if (record.ownerUid !== who.uid || !(await mayOpen(deps.records, record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  const writer = crypto.randomUUID()
  const started = await startSession(deps.db, peer.room.id, record, who.uid, writer, new Date(now()), LEASE_MS)
  if (started === 'taken') return hub.drop(peer, LIVE_CLOSE.taken)
  if (started === 'gone') return hub.drop(peer, LIVE_CLOSE.unknown)
  admit(peer, who, record, started.id)
  peer.role = 'writer'
  peer.writer = writer
  peer.rate = new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst)
  hub.counts.started++
  hub.say(peer, { type: 'started', session: started.id })
}

/** A reader opts in to the session running on the link, and is brought up to it at once. */
export async function admitJoin(hub: Admitting, peer: Peer, message: LiveJoin): Promise<void> {
  const { deps, now } = hub
  const who = await signedIn(deps, message.token)
  if (typeof who === 'number') return hub.drop(peer, who)
  const room = peer.room
  const record = await linkOf(deps, now, room.id, who, message.linkMadeAt)
  if (typeof record === 'number') return hub.drop(peer, record)
  if (!(await mayOpen(deps.records, record, who, now()))) return hub.drop(peer, LIVE_CLOSE.forbidden)
  if ([...room.peers].filter((one) => one.role === 'reader').length >= LIVE_LIMITS.readers) return hub.drop(peer, LIVE_CLOSE.refused)
  const session = await readSession(deps.db, room.id)
  if (!session || !isRunning(session, new Date(now())) || session.linkMadeAt.getTime() !== record.createdAt.getTime() || session.ownerUid !== record.ownerUid || (message.session !== undefined && message.session !== session.id)) {
    return hub.drop(peer, LIVE_CLOSE.unknown)
  }
  admit(peer, who, record, session.id)
  peer.role = 'reader'
  hub.counts.joined++
  hub.say(peer, { type: 'joined', session: session.id, n: session.n })
  // The snapshot came with the read at the join: no second read for the first one.
  if (session.base) room.base = session.base
  await hub.catchUp(room, peer, session)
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
  if (typeof who === 'number') return hub.drop(peer, who)
  // Another account on the same socket is not a renew.
  if (who.uid !== peer.who?.uid) return hub.drop(peer, LIVE_CLOSE.unauthorized)
  peer.who = who
  peer.tokenExp = who.tokenExp === undefined ? undefined : who.tokenExp * 1000
  peer.renewAt = undefined
  hub.recheck(peer.room)
}
