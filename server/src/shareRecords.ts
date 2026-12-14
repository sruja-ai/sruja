import type { Firestore, Timestamp } from '@google-cloud/firestore'

/*
 * `shares/{id}` is what the service knows about a share that is more than sealed bytes: who owns it, whether it is a
 * team link the server can read, and when it stops. Anonymous sealed bytes stay in Cloud Storage under `s/<id>`.
 *
 * A team diagram is kept as **one JSON string**, not as nested Firestore fields. Nested fields are each indexed and
 * one document is allowed at most 40,000 index entries; a large shared bundle would make saving fail only for big
 * diagrams. Firestore also refuses arrays inside arrays, which a later diagram format could hit. The field is exempted
 * from indexing in `setup.sh`.
 *
 * `expiresAt` is written as a Timestamp — a string is ignored by the TTL policy and the document would stay forever.
 * The policy watches `expiresAt` on collection `shares` (see `setup.sh`).
 */

export type ShareMode = 'link' | 'team'

export type ShareRecord = {
  /** The document id, so My links can open, update or stop a share. */
  id: string
  ownerUid: string
  mode: ShareMode
  title: string
  /** The maker's own Workspace domain. Only set for `team`. */
  teamDomain?: string
  /** 30, 90 or 365 days. Anonymous links use the service's `SHARE_DAYS` instead. */
  days?: number
  /** Digest of the edit word, for `link` shares that the browser can still replace or stop. */
  wordDigest?: string
  /** The sealed object in Cloud Storage, for `link` shares. */
  blobName?: string
  /** The diagram as one JSON string, for `team` shares. The server can read it; that is the point of the mode. */
  diagramJson?: string
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

/** What My links needs: names, titles, times and modes — never the diagram body. */
export type ShareSummary = Pick<ShareRecord, 'id' | 'ownerUid' | 'mode' | 'title' | 'teamDomain' | 'days' | 'createdAt' | 'updatedAt' | 'expiresAt'>

export type ShareStore = {
  get(id: string): Promise<ShareRecord | null>
  put(id: string, record: Omit<ShareRecord, 'id'>): Promise<void>
  delete(id: string): Promise<void>
  /** Every share this owner made, soonest to expire first. No diagram bodies. */
  listFor(ownerUid: string): Promise<ShareSummary[]>
}

/** What `shareRecords` uses of Firestore, so a test can stand in without the Google library. */
export type ShareDb = {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data?: () => Record<string, unknown> | undefined }>
      set(data: Record<string, unknown>): Promise<unknown>
      delete(): Promise<unknown>
    }
    select(...fields: string[]): {
      where(field: string, op: string, value: unknown): {
        get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
      }
    }
    where(field: string, op: string, value: unknown): {
      get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
    }
  }
}

const COLLECTION = 'shares'
/** The list fields only. The diagram body is never asked for. */
const LIST_FIELDS = ['ownerUid', 'mode', 'title', 'teamDomain', 'days', 'createdAt', 'updatedAt', 'expiresAt']

export function shareRecords(db: Firestore | ShareDb): ShareStore {
  const at = (id: string) => db.collection(COLLECTION).doc(id)
  return {
    async get(id) {
      const kept = await at(id).get()
      if (!kept.exists) return null
      return fromData(id, kept.data?.() ?? {})
    },
    async put(id, record) {
      await at(id).set(toData(record))
    },
    async delete(id) {
      await at(id).delete()
    },
    async listFor(ownerUid) {
      const asked = await db.collection(COLLECTION).select(...LIST_FIELDS).where('ownerUid', '==', ownerUid).get()
      return asked.docs
        .map((one) => summaryOf(one.id, one.data()))
        .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
    },
  }
}

function toData(record: Omit<ShareRecord, 'id'>): Record<string, unknown> {
  return {
    ownerUid: record.ownerUid,
    mode: record.mode,
    title: record.title,
    ...(record.teamDomain ? { teamDomain: record.teamDomain } : {}),
    ...(record.days ? { days: record.days } : {}),
    ...(record.wordDigest ? { wordDigest: record.wordDigest } : {}),
    ...(record.blobName ? { blobName: record.blobName } : {}),
    ...(record.diagramJson !== undefined ? { diagramJson: record.diagramJson } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    // A Date is stored as a Timestamp, which is what the TTL policy counts from.
    expiresAt: record.expiresAt,
  }
}

function fromData(id: string, data: Record<string, unknown>): ShareRecord {
  return {
    id,
    ownerUid: String(data.ownerUid ?? ''),
    mode: data.mode === 'team' ? 'team' : 'link',
    title: String(data.title ?? ''),
    ...(typeof data.teamDomain === 'string' ? { teamDomain: data.teamDomain } : {}),
    ...(typeof data.days === 'number' ? { days: data.days } : {}),
    ...(typeof data.wordDigest === 'string' ? { wordDigest: data.wordDigest } : {}),
    ...(typeof data.blobName === 'string' ? { blobName: data.blobName } : {}),
    ...(typeof data.diagramJson === 'string' ? { diagramJson: data.diagramJson } : {}),
    createdAt: when(data.createdAt),
    updatedAt: when(data.updatedAt),
    expiresAt: when(data.expiresAt),
  }
}

function summaryOf(id: string, data: Record<string, unknown>): ShareSummary {
  const full = fromData(id, data)
  return {
    id,
    ownerUid: full.ownerUid,
    mode: full.mode,
    title: full.title,
    ...(full.teamDomain ? { teamDomain: full.teamDomain } : {}),
    ...(full.days ? { days: full.days } : {}),
    createdAt: full.createdAt,
    updatedAt: full.updatedAt,
    expiresAt: full.expiresAt,
  }
}

function when(value: unknown): Date {
  if (value instanceof Date) return value
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate()
  }
  const at = new Date(value as string | number)
  // A record with no valid expiry is treated as expired: Task 4 answers 404 `none` for it.
  return Number.isNaN(at.getTime()) ? new Date(0) : at
}

export type { Timestamp }
