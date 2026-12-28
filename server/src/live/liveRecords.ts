import { LIVE_ENDS, LIVE_LIMITS, type LiveChange, type LiveEnd } from '../../../src/io/liveSession.ts'
import { SUMMARY_FIELDS, fromData, when } from '../shareDocs.ts'
import { stampOf, type LiveDb } from './liveDb.ts'
import type { ShareRecord } from '../records.ts'
import { utf8Bytes, type KeptFrame } from './liveRules.ts'

/*
 * `liveSessions/{link}` is one live session: the owner's diagram as it is being changed, shown to readers until the
 * owner ends it. It is a collection of its own, beside the links, so nothing of it is in a link's history, decisions,
 * discussions or backups, and a publish, a stop or a renewal of the link touches none of it. One document stands for
 * the link: the session running now, or the last one that ended.
 *
 * The snapshot is a document of its own, `liveSessions/{link}:base`, because a Firestore listener cannot ask for some
 * fields of a document: watched, the session document would bring the whole snapshot with every frame. It is read once
 * by an instance per snapshot, when a reader needs it. The changes after the snapshot are one JSON string on the
 * session document, the last `LIVE_LIMITS.ring` of them, so a reader that joins late, or an instance whose watch
 * skipped a delivery, is brought up to date without asking the owner. Where even those do not reach, the owner is
 * asked for another snapshot.
 *
 * `expiresAt` is the lease while the session runs, renewed by the writer's instance, and a day after it ended. The
 * TTL policy on `liveSessions.expiresAt` takes both documents from there (server/README.md).
 */

const DAY = 24 * 60 * 60 * 1000
const ENDS = LIVE_ENDS

export type LiveSession = {
  id: string
  linkMadeAt: Date
  ownerUid: string
  /** The socket that ran `start`: no other may write, not even the owner's second tab. */
  writer: string
  startedAt: Date
  /** The number of the last frame kept. */
  n: number
  /** How many frames the session has kept, toward its limit. */
  count: number
  /** The number of the last snapshot, or 0 before any. */
  baseN: number
  /** The frames of changes after the snapshot, oldest first: the last `LIVE_LIMITS.ring` of them within `LIVE_LIMITS.ringBytes`. */
  recent: { n: number; changes: LiveChange[] }[]
  /** Set by an instance whose readers lost frames, until the next snapshot clears it. */
  wantBase: boolean
  end?: LiveEnd
  endedAt?: Date
  expiresAt: Date
}

/** The snapshot of a session, as its own document holds it. */
export type LiveBase = { id: string; n: number; diagram: unknown }

/** What a read of both documents asks for: the session's fields, and the snapshot's. A watch asks for nothing less than the whole session document, which is why that one is kept small. */
const READ_FIELDS = ['id', 'linkMadeAt', 'ownerUid', 'writer', 'startedAt', 'n', 'baseN', 'count', 'wantBase', 'end', 'endedAt', 'expiresAt', 'recentJson', 'baseJson']

export const LIVE_COLLECTION = 'liveSessions'
const BASE_SUFFIX = ':base'

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** A kept frame of changes, as the ring holds it. The changes were checked against their shape when they were kept. */
const isChange = (value: unknown): value is { n: number; changes: LiveChange[] } => isFields(value) && typeof value.n === 'number' && Array.isArray(value.changes)
const sessionDoc = (db: LiveDb, linkId: string) => db.collection(LIVE_COLLECTION).doc(linkId)
const baseDoc = (db: LiveDb, linkId: string) => db.collection(LIVE_COLLECTION).doc(linkId + BASE_SUFFIX)

/** The session a document holds, or null where it holds none that can be read. */
export function sessionOf(data: Record<string, unknown> | null | undefined): LiveSession | null {
  if (!data || typeof data.id !== 'string' || typeof data.ownerUid !== 'string' || typeof data.n !== 'number' || typeof data.baseN !== 'number') return null
  let recent: LiveSession['recent'] = []
  if (data.recentJson !== undefined) {
    let read: unknown
    try {
      read = JSON.parse(String(data.recentJson))
    } catch {
      return null
    }
    if (!Array.isArray(read)) return null
    recent = read.filter(isChange)
  }
  const end = ENDS.find((one) => one === data.end)
  return {
    id: data.id,
    linkMadeAt: when(data.linkMadeAt),
    ownerUid: data.ownerUid,
    writer: typeof data.writer === 'string' ? data.writer : '',
    startedAt: when(data.startedAt),
    n: data.n,
    count: typeof data.count === 'number' ? data.count : 0,
    baseN: data.baseN,
    recent,
    wantBase: data.wantBase === true,
    ...(end ? { end } : {}),
    ...(data.endedAt === undefined ? {} : { endedAt: when(data.endedAt) }),
    expiresAt: when(data.expiresAt),
  }
}

/** Whether the session is running: not ended, and its lease not run out. */
export const isRunning = (session: LiveSession, now: Date): boolean => session.end === undefined && session.expiresAt > now

/**
 * Starts the session of a link for the writer, or says `'taken'` while another writer holds a running session. The
 * link itself is not read here: sessions are kept in a store of their own, where the links are not, and no transaction
 * spans the two. The caller reads the link, just before, and checks it is the one named, is live, and has this owner;
 * a change of the link that overtakes that read is caught by the watch of it, and no reader is let in meanwhile.
 */
export function startSession(db: LiveDb, linkId: string, linkMadeAt: Date, ownerUid: string, writer: string, now: Date, leaseMs: number): Promise<LiveSession | 'taken'> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const held = sessionOf((await tx.get(doc)).data?.())
    if (held && isRunning(held, now) && held.writer !== writer) return 'taken'
    const session: LiveSession = {
      id: crypto.randomUUID(), linkMadeAt, ownerUid, writer, startedAt: now, n: 0, count: 0, baseN: 0, recent: [], wantBase: false,
      expiresAt: new Date(now.getTime() + leaseMs),
    }
    // Whatever the last session left under this link goes: its snapshot first.
    await tx.delete(baseDoc(db, linkId))
    await tx.set(doc, {
      id: session.id, linkMadeAt, ownerUid, writer, startedAt: now, n: 0, count: 0, baseN: 0, recentJson: '[]', wantBase: false,
      // A Date is stored as a Timestamp, which is what the TTL policy counts from.
      expiresAt: session.expiresAt,
    })
    return session
  })
}

/** What one read of a link found: the link without its diagram, or that there is none, and the version of it that was read. */
export type LinkRead = { record: ShareRecord | null; version: string }

/**
 * Reads a team link without its diagram, with the version read. By that version the room tells a delivery older than
 * this read from one newer, whatever order they arrive in; a delivery no newer than the read says nothing the read
 * did not already say.
 */
export async function readLink(linkDb: LiveDb, id: string): Promise<LinkRead> {
  const [kept] = await linkDb.getAll(linkDb.collection('shares').doc(id), { fieldMask: [...SUMMARY_FIELDS] })
  const data = kept!.data()
  return { record: data ? fromData(id, data) : null, version: stampOf(kept!.updateTime ?? kept!.readTime) }
}

/** The whole session with its snapshot, for a reader that joins: two reads, one round trip. */
export async function readSession(db: LiveDb, linkId: string): Promise<(LiveSession & { base?: LiveBase }) | null> {
  const [session, base] = await db.getAll(sessionDoc(db, linkId), baseDoc(db, linkId), { fieldMask: READ_FIELDS })
  const held = sessionOf(session!.data())
  if (!held) return null
  const snapshot = baseOf(base!.data())
  return snapshot && snapshot.id === held.id && snapshot.n === held.baseN ? { ...held, base: snapshot } : held
}

/** Confirm the session after the link checks without fetching the diagram twice. */
export async function currentSession(db: LiveDb, linkId: string): Promise<LiveSession | null> {
  return sessionOf((await sessionDoc(db, linkId).get()).data?.())
}

export async function readBase(db: LiveDb, linkId: string): Promise<LiveBase | null> {
  return baseOf((await baseDoc(db, linkId).get()).data?.())
}

function baseOf(data: Record<string, unknown> | null | undefined): LiveBase | null {
  if (!data || typeof data.id !== 'string' || typeof data.n !== 'number' || typeof data.baseJson !== 'string') return null
  const diagram = parseJson(data.baseJson)
  return diagram === undefined ? null : { id: data.id, n: data.n, diagram }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** What ends a session: the ring is cleared here and the snapshot is removed by the same transaction; the document goes a day later. */
const endFields = (end: LiveEnd, now: Date): Record<string, unknown> => ({ end, endedAt: now, expiresAt: new Date(now.getTime() + DAY), wantBase: false, recentJson: '[]' })

/**
 * Keeps one frame for the writer that holds the session, or `'gone'` where it no longer does, `'lease'` where its lease
 * has run out and this frame ended it, or `'limit'` where this frame found the session past its limits and ended it.
 * A frame never brings back a lease that has run out: the writer's instance stopped keeping it, and the session is ended
 * here and now, as any instance would end it, with the snapshot removed in the same transaction.
 */
export function writeFrame(db: LiveDb, linkId: string, writer: string, frame: KeptFrame, now: Date, leaseMs: number): Promise<'ok' | 'gone' | 'lease' | 'limit'> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.writer !== writer || current.end !== undefined) return 'gone'
    if (!isRunning(current, now)) {
      await tx.update(doc, endFields('lease', now))
      await tx.delete(baseDoc(db, linkId))
      return 'lease'
    }
    const count = current.count + 1
    if (count > LIVE_LIMITS.frames || now.getTime() - current.startedAt.getTime() >= LIVE_LIMITS.minutes * 60_000) {
      await tx.update(doc, endFields('limit', now))
      await tx.delete(baseDoc(db, linkId))
      return 'limit'
    }
    const expiresAt = new Date(now.getTime() + leaseMs)
    if (frame.snapshot !== undefined) {
      await tx.update(doc, { n: frame.n, baseN: frame.n, recentJson: '[]', wantBase: false, count, expiresAt })
      await tx.set(baseDoc(db, linkId), { id: current.id, n: frame.n, baseJson: frame.snapshot, expiresAt: new Date(now.getTime() + DAY) })
    } else {
      // The ring is bounded in frames and in bytes, so the document every instance watches stays small.
      const recent = [...current.recent.filter((one) => one.n > current.baseN), { n: frame.n, changes: frame.changes ?? [] }].slice(-LIVE_LIMITS.ring)
      while (recent.length > 1 && utf8Bytes(JSON.stringify(recent)) > LIVE_LIMITS.ringBytes) recent.shift()
      await tx.update(doc, { n: frame.n, recentJson: JSON.stringify(recent), count, expiresAt })
    }
    return 'ok'
  }, 'single-read')
}

/**
 * Ends the session, and returns whether this call did. With `writer`, only the session that writer holds; with `id`,
 * only that session; with `leaseOut`, only one whose lease has run out, whoever held it, as another instance finds it.
 */
export function endSession(db: LiveDb, linkId: string, which: { writer?: string; id?: string; leaseOut?: boolean }, end: LiveEnd, now: Date): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.end !== undefined) return false
    if (which.id !== undefined && current.id !== which.id) return false
    if (which.writer !== undefined && current.writer !== which.writer) return false
    if (which.leaseOut === true && current.expiresAt > now) return false
    await tx.update(doc, endFields(end, now))
    await tx.delete(baseDoc(db, linkId))
    return true
  }, 'single-read')
}

/**
 * Moves the lease forward, only where the session is still the one this writer holds and its lease has not run out: a
 * renewal after that would bring back a session every other instance is right to end.
 */
export function renewLease(db: LiveDb, linkId: string, writer: string, now: Date, leaseMs: number): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.writer !== writer || !isRunning(current, now)) return false
    await tx.update(doc, { expiresAt: new Date(now.getTime() + leaseMs) })
    return true
  }, 'single-read')
}

/** Asks the owner for a snapshot, where the session is running and has not been asked yet. */
export function askForSnapshot(db: LiveDb, linkId: string, id: string, now: Date): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== id || current.wantBase || !isRunning(current, now)) return false
    await tx.update(doc, { wantBase: true })
    return true
  }, 'single-read')
}
