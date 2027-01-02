/** One document handle: the only face of `collection().doc()` the store needs. */
export type ShareDoc = {
  /** `updateTime` changes with every write. It is only good for handing back to `delete`. */
  get(): Promise<{ exists: boolean; data?: () => Record<string, unknown> | undefined; updateTime?: unknown }>
  set(data: Record<string, unknown>, options?: { merge?: boolean }): Promise<unknown>
  /** With `lastUpdateTime`, fails with `isChangedSince` where the document has been written or deleted since that read. */
  delete(only?: { lastUpdateTime: unknown }): Promise<unknown>
}

/** Whether a delete failed because the document is no longer as it was read: Firestore's FAILED_PRECONDITION, or NOT_FOUND. */
export const isChangedSince = (error: unknown): boolean => [9, 5].includes((error as { code?: number } | null)?.code ?? 0)

type GroupRows = Promise<{ docs: { id: string; data: () => Record<string, unknown>; ref: { parent: { parent: { id: string } } } }[] }>

type ShareRows = Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>

export type ShareProjection = {
  get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
  where(field: string, op: string, value: unknown): ShareProjection
}

/**
 * What the records use of Firestore, so a test can stand in without the Google library. This file must not import that
 * library, not even its types: `src/testing/teamService.ts` brings it into the page's build, which has no server packages.
 */
export type ShareDb = {
  /** A field value that removes the field in a document update. */
  readonly deleteField: unknown
  /** Returns a server-side atomic numeric increment sentinel when the backend supports it. */
  increment?(delta: number): unknown
  collection(name: string): {
    doc(id: string): ShareDoc
    get(): Promise<{ docs: { id: string; data: () => Record<string, unknown> }[] }>
    /** Sums a numeric field across the collection using server-side aggregation when supported (1 billed read per 1,000 entries in Firestore). */
    sum?(field: string): Promise<number>
    select(...fields: string[]): ShareProjection
    where(field: string, op: string, value: unknown): {
      get(): ShareRows
      orderBy(field: string, direction: 'asc' | 'desc'): { limit(count: number): { get(): ShareRows } }
    }
  }
  /** Reads several documents at once, outside any transaction. One that is missing has no data. */
  getAll: ShareTransaction['getAll']
  /** Reads across every collection of one name, whatever share it sits under. */
  collectionGroup(name: string): {
    where(field: string, op: string, value: unknown): {
      get(): GroupRows
      select(...fields: string[]): { get(): GroupRows }
    }
  }
  /**
   * Every read and write in `fn` lands together or not at all, and what `fn` says comes back. Only a read taken
   * through `tx.get` or `tx.getAll` joins the transaction — a plain `get()` beside it is not checked against what else wrote
   * while `fn` ran, so two callers could both find the check true and both write. The ops take the same doc objects
   * `collection().doc()` returns. The optional hint permits a conditional batch if the only read is the document updated.
   */
  runTransaction<T>(fn: (tx: ShareTransaction) => Promise<T>, hint?: 'single-read'): Promise<T>
}

export type ShareTransaction = {
  get(query: ShareProjection): ReturnType<ShareProjection['get']>
  get(doc: ShareDoc): ReturnType<ShareDoc['get']>
  /** Each answer also carries the document's `updateTime`, and the `readTime` of the read, where the store has them: what tells one version of a document from a later one. */
  getAll(...args: [...ShareDoc[], { fieldMask: string[] }]): Promise<{ id: string; data(): Record<string, unknown> | undefined; updateTime?: unknown; readTime?: unknown }[]>
  update(doc: ShareDoc, data: Record<string, unknown>): unknown
  set(doc: ShareDoc, data: Record<string, unknown>): Promise<unknown>
  delete(doc: ShareDoc): Promise<unknown>
}
