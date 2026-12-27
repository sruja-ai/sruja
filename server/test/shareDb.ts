import type { LiveDb } from '../src/live/liveDb.ts'
import type { ShareDoc, ShareProjection } from '../src/shareDb.ts'

/*
 * The version methods run against a fake db, so these run without an emulator. The fake keeps every document in one
 * map keyed by its whole path, and
 * `collectionGroup` scans every collection path that ends in the name.
 */

  /** The fake also watches documents the way Firestore does, for the live sessions, with handles a test uses to stand for an instance that skipped a delivery, a watch that failed for good, a write that failed, and a read in flight. */
export type FakeDb = LiveDb & {
  /**
   * A whole path here is not delivered to its watchers until `release` names it; a path followed by `#n` holds only
   * its n-th subscription, as one service instance's listener among several on the same document.
   */
  held: Set<string>
  /** How many times each path has been delivered to a watcher. */
  deliveries: Map<string, number>
  /** Delivers a held path as it is now, the way Firestore catches up. */
  release(path: string): void
  /**
   * Ends watch(es) of a document for good, as Firestore does when a listen has failed: each is told once, and delivered
   * nothing more. With an index, only the n-th subscription, one instance's listener; without, every one of them.
   */
  failWatch(collection: string, id: string, index?: number, error?: unknown): void
  /** Makes the next transaction fail, as a backend that cannot be reached for a moment. */
  failNextWrite(): void
  /**
   * Holds reads of one path outside any transaction in flight until released; `asked` counts the reads held so far.
   * With `'summary'`, only the reads of some fields (`getAll`) are held, as the share records read a link's access: a
   * route's own read of the whole document still goes through.
   */
  holdReadsOf(path: string, via?: 'summary'): { readonly asked: number; release(): void }
  /** Makes the next read outside any transaction fail, as a backend that cannot be reached for a moment. */
  failNextRead(): void
  /** Holds the landing of the next transactions that write one path, after they have run and before they are kept, until released; `asked` counts the writes held. */
  holdCommitsOf(path: string): { readonly asked: number; release(): void }
}

/** A fake doc carries the whole path it was made for, which the ShareDoc face does not speak of. */
type FakeDoc = ShareDoc & { key: string }
/** Like Firestore's, its `data` works only when called on the snapshot. The kept object is new after every write, so it can stand for the time of the write. */
class FakeSnapshot {
  readonly exists = true
  readonly updateTime: Record<string, unknown>
  constructor(kept: Record<string, unknown>) {
    this.updateTime = kept
  }
  data() {
    return this.updateTime
  }
}
type FakeProjection = ShareProjection & { path: string; fields: string[] }
type ReadResult = Awaited<ReturnType<ShareDoc['get'] | ShareProjection['get']>>
/** One listener on a document, as a service instance holds it. */
type Watch = { tell: (data: Record<string, unknown> | null) => void; lost: (error: unknown) => void }

/** A fake db. `txGot` — when given — collects the whole path of every doc a transaction read through `tx.get`. */
export function aFakeDb(txGot?: string[]): FakeDb {
  const docs = new Map<string, Record<string, unknown>>()
  const deleteField = Symbol('delete field')
  const watchers = new Map<string, Watch[]>()
  const held = new Set<string>()
  const deliveries = new Map<string, number>()
  /** Tells the watchers of a path, a moment later as Firestore does, what it holds now: the whole document, since a Firestore listener cannot ask for less. A held path, or a held subscription, is not told. */
  const deliver = (key: string) => {
    queueMicrotask(() => {
      const watcher = watchers.get(key)
      if (!watcher) return
      const data = docs.get(key)
      let told = 0
      watcher.forEach((one, index) => {
        if (held.has(key) || held.has(`${key}#${index}`)) return
        one.tell(data === undefined ? null : { ...data })
        told++
      })
      if (told) deliveries.set(key, (deliveries.get(key) ?? 0) + 1)
    })
  }
  const notify = (key: string) => deliver(key)
  const release = (key: string) => {
    held.delete(key)
    deliver(key)
  }
  const failWatch = (collection: string, id: string, index?: number, error: unknown = new Error('watch lost')) => {
    const key = `${collection}/${id}`
    const watcher = watchers.get(key)
    if (!watcher) return
    // One listener that has failed is gone for that instance; the others on the document go on.
    if (index !== undefined) {
      const one = watcher[index]
      if (!one) return
      watcher.splice(index, 1)
      one.lost(error)
      if (watcher.length === 0) watchers.delete(key)
      return
    }
    watchers.delete(key)
    for (const one of watcher) one.lost(error)
  }
  let failNextWrite = false
  /** The read in flight: of one path, outside any transaction, begun while it is held, answering only when released and with what it had read at the time. */
  let readGate: { key: string; promise: Promise<void>; asked: number; summaryOnly: boolean } | undefined
  const inFlight = async (key: string, summary = false): Promise<void> => {
    if (readGate?.key !== key || (readGate.summaryOnly && !summary)) return
    readGate.asked++
    await readGate.promise
  }
  const holdReadsOf = (key: string, via?: 'summary') => {
    let open = () => {}
    const promise = new Promise<void>((resolve) => {
      open = resolve
    })
    readGate = { key, promise, asked: 0, summaryOnly: via === 'summary' }
    return {
      get asked() {
        return readGate?.promise === promise ? readGate.asked : -1
      },
      release: () => {
        if (readGate?.promise === promise) readGate = undefined
        open()
      },
    }
  }
  let failNextRead = false
  /** The write made but not landed: transactions that write one path wait, after running, until released. */
  let commitGate: { key: string; promise: Promise<void>; asked: number } | undefined
  const holdCommitsOf = (key: string) => {
    let open = () => {}
    const promise = new Promise<void>((resolve) => {
      open = resolve
    })
    commitGate = { key, promise, asked: 0 }
    return {
      get asked() {
        return commitGate?.promise === promise ? commitGate.asked : -1
      },
      release: () => {
        if (commitGate?.promise === promise) commitGate = undefined
        open()
      },
    }
  }
  /** Every document of one collection path, keyed by its last path segment. */
  const under = (path: string) =>
    [...docs.entries()]
      .filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
      .map(([key, data]) => ({ id: key.slice(path.length + 1), data }))
  const matches = (data: Record<string, unknown>, field: string, op: string, value: unknown) => {
    const kept = data[field]
    if (op === '==') return kept === value
    if (op === 'array-contains') return Array.isArray(kept) && kept.includes(value)
    if (kept instanceof Date && value instanceof Date && op === '>') return kept > value
    if (typeof kept !== 'number' || typeof value !== 'number') return false
    if (op === '<') return kept < value
    if (op === '<=') return kept <= value
    if (op === '>') return kept > value
    if (op === '>=') return kept >= value
    return false
  }
  const only = (data: Record<string, unknown>, fields: readonly string[]) => {
    const picked: Record<string, unknown> = {}
    for (const field of fields) picked[field] = data[field]
    return picked
  }
  /** The fake's docs remember their whole path, so the transaction ops can find them in the map. */
  const makeDoc = (path: string, id: string): FakeDoc => {
    const key = `${path}/${id}`
    return {
      key,
      async get() {
        if (failNextRead) {
          failNextRead = false
          throw Object.assign(new Error('The backend is unavailable'), { code: 14 })
        }
        const data = docs.get(key)
        await inFlight(key)
        return data === undefined ? { exists: false } : new FakeSnapshot(data)
      },
      async set(data: Record<string, unknown>) {
        docs.set(key, data)
        notify(key)
      },
      async delete(only) {
        if (only && docs.get(key) !== only.lastUpdateTime) throw Object.assign(new Error('Changed since'), { code: 9 })
        docs.delete(key)
        notify(key)
      },
    }
  }

  const db: FakeDb = {
    deleteField,
    held,
    deliveries,
    release,
    failWatch,
    failNextWrite: () => {
      failNextWrite = true
    },
    failNextRead: () => {
      failNextRead = true
    },
    holdReadsOf,
    holdCommitsOf,
    watch(collection, id, onData, onLost) {
      const key = `${collection}/${id}`
      const watcher = watchers.get(key) ?? []
      watchers.set(key, watcher)
      const one: Watch = { tell: onData, lost: onLost }
      watcher.push(one)
      // The state as it is now, a moment later, as Firestore's first delivery: held like any other where the test holds it.
      deliver(key)
      return () => {
        const at = watcher.indexOf(one)
        if (at !== -1) watcher.splice(at, 1)
        if (watcher.length === 0 && watchers.get(key) === watcher) watchers.delete(key)
      }
    },
    collection(name: string) {
      return {
        doc: (id: string) => makeDoc(name, id),
        async get() {
          return { docs: under(name).map(({ id, data }) => ({ id, data: () => data })) }
        },
        select(...fields: string[]) {
          const query: FakeProjection = {
            path: name,
            fields,
            async get() {
              return { docs: under(name).map(({ id, data }) => ({ id, data: () => only(data, fields) })) }
            },
            where: (field: string, op: string, value: unknown) => ({
              async get() {
                return {
                  docs: under(name)
                    .filter(({ data }) => matches(data, field, op, value))
                    .map(({ id, data }) => ({ id, data: () => only(data, fields) })),
                }
              },
            }),
          }
          return query
        },
        where: (field: string, op: string, value: unknown) => ({
          async get() {
            return {
              docs: under(name)
                .filter(({ data }) => matches(data, field, op, value))
                .map(({ id, data }) => ({ id, data: () => data })),
            }
          },
          orderBy: (by: string, direction: 'asc' | 'desc') => ({
            limit: (count: number) => ({
              async get() {
                const rows = under(name).filter(({ data }) => matches(data, field, op, value))
                rows.sort((one, other) => (Number(one.data[by]) - Number(other.data[by])) * (direction === 'asc' ? 1 : -1))
                return { docs: rows.slice(0, count).map(({ id, data }) => ({ id, data: () => data })) }
              },
            }),
          }),
        }),
      }
    },
    async getAll(...args) {
      const { fieldMask } = args.pop() as { fieldMask: string[] }
      if (failNextRead) {
        failNextRead = false
        throw Object.assign(new Error('The backend is unavailable'), { code: 14 })
      }
      return Promise.all(args.filter((doc): doc is FakeDoc => 'key' in doc).map(async ({ key }) => {
        const data = docs.get(key)
        await inFlight(key, true)
        return { id: key.split('/').at(-1)!, data: () => data && only(data, fieldMask) }
      }))
    },
    collectionGroup(name: string) {
      return {
        where: (field: string, op: string, value: unknown) => ({
          select(...fields: string[]) {
            return { get: async () => {
              const { docs } = await this.get()
              return { docs: docs.map(row => ({ ...row, data: () => only(row.data(), fields) })) }
            } }
          },
          async get() {
            const found = [...docs.entries()]
              .map(([key, data]) => ({ parts: key.split('/'), data }))
              .filter(({ parts, data }) => parts[parts.length - 2] === name && matches(data, field, op, value))
              .map(({ parts, data }) => ({
                id: parts[parts.length - 1]!,
                data: () => data,
                ref: { parent: { parent: { id: parts[parts.length - 3]! } } },
              }))
            return { docs: found }
          },
        }),
      }
    },
    // Like Firestore, writes land together at the end. Changes to documents or the membership of projected
    // collections read in the transaction make the transaction run again.
    async runTransaction(fn) {
      if (failNextWrite) {
        failNextWrite = false
        throw Object.assign(new Error('The backend is unavailable'), { code: 14 })
      }
      for (;;) {
        const read = new Map<string, Record<string, unknown> | undefined>()
        const collectionSizes = new Map<string, number>()
        const written = new Map<string, Record<string, unknown> | null>()
        function get(doc: ShareDoc): ReturnType<ShareDoc['get']>
        function get(query: ShareProjection): ReturnType<ShareProjection['get']>
        async function get(target: ShareDoc | ShareProjection): Promise<ReadResult> {
          if ('set' in target) {
            const key = (target as FakeDoc).key
            txGot?.push(key)
            const own = written.get(key)
            if (own !== undefined) return own === null ? { exists: false } : { exists: true, data: () => own }
            const data = docs.get(key)
            read.set(key, data)
            return data === undefined ? { exists: false } : { exists: true, data: () => data }
          }
          const { path, fields } = target as FakeProjection
          const rows = under(path)
          collectionSizes.set(path, rows.length)
          for (const { id, data } of rows) {
            const key = `${path}/${id}`
            txGot?.push(key)
            read.set(key, data)
          }
          return { docs: rows.map(({ id, data }) => ({ id, data: () => only(data, fields) })) }
        }
        const said = await fn({
          get,
          async getAll(...args) {
            const { fieldMask } = args.pop() as { fieldMask: string[] }
            const refs = args.filter((doc): doc is FakeDoc => 'key' in doc)
            return Promise.all(refs.map(async (doc) => {
              const data = (await this.get(doc)).data?.()
              return { id: doc.key.split('/').at(-1)!, data: () => data && only(data, fieldMask) }
            }))
          },
          update(doc, fields) {
            const key = (doc as FakeDoc).key
            const data = docs.get(key)
            if (!data) throw new Error('Cannot update a missing document')
            const updated = { ...data }
            for (const [field, value] of Object.entries(fields)) {
              if (value === deleteField) delete updated[field]
              else updated[field] = value
            }
            written.set(key, updated)
          },
          set: async (doc, data) => written.set((doc as FakeDoc).key, data),
          delete: async (doc) => written.set((doc as FakeDoc).key, null),
        })
        // A write made but not landed waits here, as a transaction in flight on a slow backend.
        if (commitGate && written.has(commitGate.key)) {
          commitGate.asked++
          await commitGate.promise
        }
        if ([...read].some(([key, data]) => docs.get(key) !== data)) continue
        if ([...collectionSizes].some(([path, size]) => under(path).length !== size)) continue
        for (const [key, data] of written) {
          if (data === null) docs.delete(key)
          else docs.set(key, data)
          notify(key)
        }
        return said
      }
    },
  }
  return db
}
