import type { Firestore, Timestamp } from '@google-cloud/firestore'

/*
 * `shares/{id}` is what the service knows about a share that is more than sealed bytes: who owns it, whether it is a
 * team link the server can read, and when it stops. Team bodies live in the same document so a signed-in teammate can
 * be given the diagram without a key in the link. Anonymous sealed bytes stay in Cloud Storage under `s/<id>`.
 *
 * `expiresAt` is written as a Timestamp — a string is ignored by the TTL policy and the document would stay forever.
 */

export type ShareMode = 'link' | 'team'

export type ShareRecord = {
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
  /** The diagram JSON, for `team` shares. The server can read it; that is the point of the mode. */
  diagram?: unknown
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

export type ShareStore = {
  get(id: string): Promise<ShareRecord | null>
  put(id: string, record: ShareRecord): Promise<void>
  delete(id: string): Promise<void>
  /** Every share this owner made, soonest to expire last. */
  listFor(ownerUid: string): Promise<ShareRecord[]>
}

/** What `shareRecords` uses of Firestore, so a test can stand in without the Google library. */
export type ShareDb = {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data?: () => Record<string, unknown> | undefined }>
      set(data: Record<string, unknown>): Promise<unknown>
      delete(): Promise<unknown>
    }
    where(field: string, op: string, value: unknown): {
      get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
    }
  }
}

const COLLECTION = 'shares'

export function shareRecords(db: Firestore | ShareDb): ShareStore {
  const at = (id: string) => db.collection(COLLECTION).doc(id)
  return {
    async get(id) {
      const kept = await at(id).get()
      if (!kept.exists) return null
      return fromData(kept.data?.() ?? {})
    },
    async put(id, record) {
      await at(id).set(toData(record))
    },
    async delete(id) {
      await at(id).delete()
    },
    async listFor(ownerUid) {
      const asked = await db.collection(COLLECTION).where('ownerUid', '==', ownerUid).get()
      return asked.docs
        .map((one) => fromData(one.data()))
        .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
    },
  }
}

function toData(record: ShareRecord): Record<string, unknown> {
  return {
    ownerUid: record.ownerUid,
    mode: record.mode,
    title: record.title,
    ...(record.teamDomain ? { teamDomain: record.teamDomain } : {}),
    ...(record.days ? { days: record.days } : {}),
    ...(record.wordDigest ? { wordDigest: record.wordDigest } : {}),
    ...(record.blobName ? { blobName: record.blobName } : {}),
    ...(record.diagram !== undefined ? { diagram: record.diagram } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    // A Date is stored as a Timestamp, which is what the TTL policy counts from.
    expiresAt: record.expiresAt,
  }
}

function fromData(data: Record<string, unknown>): ShareRecord {
  const when = (value: unknown): Date => {
    if (value instanceof Date) return value
    if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate()
    }
    return new Date(value as string | number)
  }
  return {
    ownerUid: String(data.ownerUid ?? ''),
    mode: data.mode === 'team' ? 'team' : 'link',
    title: String(data.title ?? ''),
    ...(typeof data.teamDomain === 'string' ? { teamDomain: data.teamDomain } : {}),
    ...(typeof data.days === 'number' ? { days: data.days } : {}),
    ...(typeof data.wordDigest === 'string' ? { wordDigest: data.wordDigest } : {}),
    ...(typeof data.blobName === 'string' ? { blobName: data.blobName } : {}),
    ...(data.diagram !== undefined ? { diagram: data.diagram } : {}),
    createdAt: when(data.createdAt),
    updatedAt: when(data.updatedAt),
    expiresAt: when(data.expiresAt),
  }
}

export type { Timestamp }
