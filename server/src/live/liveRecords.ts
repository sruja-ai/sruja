import { LIVE_ENDS, LIVE_LIMITS, type LiveChange, type LiveEnd, type LiveStatus } from '../../../src/io/liveSession.ts'
import { SUMMARY_FIELDS, fromData, when } from '../shareDocs.ts'
import { stampOf, type LiveDb } from './liveDb.ts'
import type { ShareDoc, ShareTransaction } from '../shareDb.ts'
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
 * Control of the drawing is kept here too, so that every instance watches it and a frame is authorized against it in
 * the frame's own transaction: the owner writes unless `controller` names the one reader it let write, at a generation
 * (`controlGen`) that moves with every transfer. A reader's frame names the generation it was granted, the owner's the
 * one it holds once any has passed, and one from another socket, or from an earlier generation, is not kept; nor is
 * the document's number written again or skipped, whatever the sender's instance last heard.
 *
 * `expiresAt` is the lease while the session runs, renewed by the writer's instance, and a day after it ended. The
 * TTL policy on `liveSessions.expiresAt` takes both documents from there (server/README.md).
 */

const DAY = 24 * 60 * 60 * 1000
const ENDS = LIVE_ENDS

/** The reader who holds control of the drawing: the socket it was granted to, and the generation it writes with. No other socket may write, not even the same account's second tab. */
export type LiveController = { key: string; label: string; g: number; /** The grant's own lease, renewed by the controller's instance; one that has run out returns control to the owner. */ expiresAt: Date }

/** A reader's request for control, waiting for the owner's answer. `account` is a hash of the session and the account, so two tabs of one account are known apart from two accounts without the document holding the account. */
export type LiveControlRequest = { id: string; key: string; account: string; label: string; at: Date; expiresAt: Date }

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
  /** One more with every transfer of control: a grant, a release, a reclaim, or a return. A frame from a reader names the generation it was granted. */
  controlGen: number
  /** The reader who may write now. Absent while the owner, who is the writer, holds control. */
  controller?: LiveController
  /** Requests waiting for the owner's answer. */
  requests: LiveControlRequest[]
  end?: LiveEnd
  endedAt?: Date
  expiresAt: Date
}

/** The snapshot of a session, as its own document holds it. */
export type LiveBase = { id: string; n: number; diagram: unknown }

/** Who keeps a frame: the owner, by the key it wrote with and the generation its frame names, where it names one; or a reader, by the key and generation of its grant in the session it joined. */
export type FrameHolder = { writer: string; g?: number } | { key: string; g: number; session: string }

/** What keeping a frame came to where its number was not kept: refused as a duplicate or a gap by the document, with the number the document holds. */
export type FrameRefused = { refused: 'stale' | 'gap' | 'base'; kept: number }

/** What a read of both documents asks for: the session's fields, and the snapshot's. A watch asks for nothing less than the whole session document, which is why that one is kept small. */
const READ_FIELDS = ['id', 'linkMadeAt', 'ownerUid', 'writer', 'startedAt', 'n', 'baseN', 'count', 'wantBase', 'controlGen', 'controller', 'requests', 'end', 'endedAt', 'expiresAt', 'recentJson', 'baseJson']

export const LIVE_COLLECTION = 'liveSessions'
const BASE_SUFFIX = ':base'

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** A kept frame of changes, as the ring holds it. The changes were checked against their shape when they were kept. */
const isChange = (value: unknown): value is { n: number; changes: LiveChange[] } => isFields(value) && typeof value.n === 'number' && Array.isArray(value.changes)
const isKey = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 128
export const sessionDoc = (db: LiveDb, linkId: string) => db.collection(LIVE_COLLECTION).doc(linkId)
const baseDoc = (db: LiveDb, linkId: string) => db.collection(LIVE_COLLECTION).doc(linkId + BASE_SUFFIX)

/** The reader holding control as a document holds it, or undefined where none does or it cannot be read. */
function controllerOf(value: unknown): LiveController | undefined {
  if (!isFields(value) || !isKey(value.key) || typeof value.g !== 'number' || !Number.isInteger(value.g) || value.g < 0) return undefined
  return { key: value.key, label: typeof value.label === 'string' ? value.label : '', g: value.g, expiresAt: when(value.expiresAt) }
}

/** The requests waiting, as a document holds them; one that cannot be read is left out. */
function requestsOf(value: unknown): LiveControlRequest[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((one: unknown) => {
    if (!isFields(one) || !isKey(one.id) || !isKey(one.key)) return []
    const request: LiveControlRequest = {
      id: one.id, key: one.key, account: typeof one.account === 'string' ? one.account : '', label: typeof one.label === 'string' ? one.label : '',
      at: when(one.at), expiresAt: when(one.expiresAt),
    }
    return [request]
  })
}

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
  const controller = controllerOf(data.controller)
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
    controlGen: typeof data.controlGen === 'number' && Number.isInteger(data.controlGen) && data.controlGen >= 0 ? data.controlGen : 0,
    ...(controller ? { controller } : {}),
    requests: requestsOf(data.requests),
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
      id: crypto.randomUUID(), linkMadeAt, ownerUid, writer, startedAt: now, n: 0, count: 0, baseN: 0, recent: [], wantBase: false, controlGen: 0, requests: [],
      expiresAt: new Date(now.getTime() + leaseMs),
    }
    // Whatever the last session left under this link goes: its snapshot first.
    await tx.delete(baseDoc(db, linkId))
    await tx.set(doc, {
      id: session.id, linkMadeAt, ownerUid, writer, startedAt: now, n: 0, count: 0, baseN: 0, recentJson: '[]', wantBase: false, controlGen: 0,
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

/** What ends a session: the ring is cleared here, the snapshot is removed by the same transaction, and so is who held or asked for control, which is nobody's once nobody draws; the document goes a day later. */
const endFields = (db: LiveDb, end: LiveEnd, now: Date): Record<string, unknown> => ({ end, endedAt: now, expiresAt: new Date(now.getTime() + DAY), wantBase: false, recentJson: '[]', controller: db.deleteField, requests: db.deleteField })

/**
 * Keeps one frame for the socket that holds control, or says why not: `'gone'` where the owner's session is no longer
 * the one it wrote, `'control'` where the sender does not hold control now (the owner while a reader does, a reader
 * from another socket or an earlier generation, or one whose grant's lease has run out, which this very frame returns;
 * the owner at another generation than the document's, or naming none where one has passed), `'lease'` where the
 * session's lease has run out and this frame ended it, or `'limit'` where this frame found the session past its
 * limits and ended it. Control is decided here, against the document, in the transaction that writes: whichever
 * instance the frame came from, it is kept only where the document still says this socket may write, under the
 * generation the frame itself names. So is the number: the document's is the last word, since the sender's instance
 * may not have heard of frames kept after a delivery it skipped. A frame is kept only at the document's next number,
 * never one kept already nor one that skips; the one frame that may name the last number kept is its sender's own,
 * kept a moment before and answered with a fault, and the same again is answered as kept with nothing written. A
 * frame never brings back a lease that has run out: the writer's instance stopped keeping it, and the session is
 * ended here and now, as any instance would end it, with the snapshot removed in the same transaction. A reader's
 * frame moves its grant's lease forward as the owner's moves the session's.
 */
export function writeFrame(db: LiveDb, linkId: string, holder: FrameHolder, frame: KeptFrame, now: Date, leaseMs: number, control = false): Promise<'ok' | 'gone' | 'control' | 'lease' | 'limit' | FrameRefused> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.end !== undefined) return 'gone'
    // Least privilege first: a frame from a socket that does not hold control changes nothing, not even an ended session.
    if ('writer' in holder) {
      if (current.writer !== holder.writer) return 'gone'
      // The owner names the generation it writes with where its frame carries one; one that carries none is kept only while no transfer has passed, since after one the generation its sender held is not known.
      if (current.controller || (holder.g === undefined ? current.controlGen !== 0 : holder.g !== current.controlGen)) return 'control'
    } else if (current.id !== holder.session || current.controller?.key !== holder.key || current.controller.g !== holder.g) return 'control'
    else if (current.controller.expiresAt <= now) {
      // The controller's instance stopped renewing the grant: it is returned here, as any instance would return it, and the frame is not kept.
      await tx.update(doc, { controlGen: current.controlGen + 1, controller: db.deleteField })
      return 'control'
    }
    if (!isRunning(current, now)) {
      await tx.update(doc, endFields(db, 'lease', now))
      await tx.delete(baseDoc(db, linkId))
      return 'lease'
    }
    const count = current.count + 1
    if (count > LIVE_LIMITS.frames || now.getTime() - current.startedAt.getTime() >= LIVE_LIMITS.minutes * 60_000) {
      await tx.update(doc, endFields(db, 'limit', now))
      await tx.delete(baseDoc(db, linkId))
      return 'limit'
    }
    // The number is held to the document here, as the last word: a frame kept again would send a reader the same number twice, and one that skips a number would leave it with a diagram that never was. The one frame that may name the last number kept is its sender's own, kept a moment before and answered with a fault: the same again is answered as kept, and nothing is written.
    if (frame.n < current.n) return { refused: 'stale', kept: current.n }
    if (frame.n === current.n) return (await keptAgain(tx, baseDoc(db, linkId), current, frame)) ? 'ok' : { refused: 'stale', kept: current.n }
    if (frame.n > current.n + 1) return { refused: 'gap', kept: current.n }
    const expiresAt = new Date(now.getTime() + leaseMs)
    const grant = current.controller ? { controller: { ...current.controller, expiresAt } } : {}
    if (frame.snapshot !== undefined) {
      await tx.update(doc, { n: frame.n, baseN: frame.n, recentJson: '[]', wantBase: false, count, expiresAt, ...grant })
      await tx.set(baseDoc(db, linkId), { id: current.id, n: frame.n, baseJson: frame.snapshot, expiresAt: new Date(now.getTime() + DAY) })
    } else {
      // The ring is bounded in frames and in bytes, so the document every instance watches stays small.
      const recent = [...current.recent.filter((one) => one.n > current.baseN), { n: frame.n, changes: frame.changes ?? [] }]
      // With handoffs any participant may become the next writer. Keep a complete
      // snapshot + changes at all times, even when a listener skips the transfer.
      if (control && (recent.length > LIVE_LIMITS.ring || utf8Bytes(JSON.stringify(recent)) > LIVE_LIMITS.ringBytes)) {
        return { refused: 'base', kept: current.n }
      }
      if (recent.length > LIVE_LIMITS.ring) recent.splice(0, recent.length - LIVE_LIMITS.ring)
      while (recent.length > 1 && utf8Bytes(JSON.stringify(recent)) > LIVE_LIMITS.ringBytes) recent.shift()
      await tx.update(doc, { n: frame.n, recentJson: JSON.stringify(recent), count, expiresAt, ...grant })
    }
    return 'ok'
  }, 'single-read')
}

/** Whether a frame naming the last number kept is that very frame kept again: the same snapshot as the base holds, or the same changes as the ring holds at that number. */
async function keptAgain(tx: ShareTransaction, base: ShareDoc, current: LiveSession, frame: KeptFrame): Promise<boolean> {
  if (frame.snapshot !== undefined) return current.baseN === frame.n && (await tx.get(base)).data?.()?.baseJson === frame.snapshot
  const kept = current.recent.find((one) => one.n === frame.n)
  return kept !== undefined && JSON.stringify(kept.changes) === JSON.stringify(frame.changes ?? [])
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
    await tx.update(doc, endFields(db, end, now))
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

/** What `GET /s/<id>/live` says to someone who may open the link: the session running on the link now, or null. */
export async function liveStatus(db: LiveDb, record: ShareRecord, date: () => Date): Promise<LiveStatus> {
  const session = await readSession(db, record.id)
  if (!session || !isRunning(session, date()) || session.linkMadeAt.getTime() !== record.createdAt.getTime()) return { live: null }
  return { live: { session: session.id, startedAt: session.startedAt.toISOString(), n: session.n } }
}
