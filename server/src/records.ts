/*
 * The shape of an owned or team link. This file has no Google imports: the share service's `service.ts` is type-checked
 * with the app, which never installs the Firestore library. `shareRecords.ts` is the implementation against Firestore.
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
