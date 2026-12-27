import type { LiveDb } from '../src/live/liveDb.ts'
import type { ShareDoc, ShareProjection } from '../src/shareDb.ts'

/*
 * The version methods run against a fake db, so these run without an emulator. The fake keeps every document in one
 * map keyed by its whole path, and
 * `collectionGroup` scans every collection path that ends in the name.
 */

/** The fake also watches documents the way Firestore does, for the live sessions, with two handles a test uses to stand for an instance that skipped a delivery. */
export type FakeDb = LiveDb & {
  /** A whole path here is not delivered to its watchers until `release` names it. */
  held: Set<string>
  /** How many times each path has been delivered to a watcher. */
  deliveries: Map<string, number>
  /** Delivers a held path as it is now, the way Firestore catches up. */
  release(path: string): void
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
type Watcher = { fields: readonly string[]; tell: ((data: Record<string, unknown> | null) => void)[] }

/** A fake db. `txGot` — when given — collects the whole path of every doc a transaction read through `tx.get`. */
export function aFakeDb(txGot?: string[]): FakeDb {
  const docs = new Map<string, Record<string, unknown>>()
  const deleteField = Symbol('delete field')
  const watchers = new Map<string, Watcher>()
  const held = new Set<string>()
  const deliveries = new Map<string, number>()
  /** Tells the watchers of a path, a moment later as Firestore does, what it holds now. A held path is not told. */
  const deliver = (key: string) => {
    queueMicrotask(() => {
      const watcher = watchers.get(key)
      if (!watcher || held.has(key)) return
      deliveries.set(key, (deliveries.get(key) ?? 0) + 1)
      const data = docs.get(key)
      for (const tell of watcher.tell) tell(data === undefined ? null : only(data, watcher.fields))
    })
  }
  const notify = (key: string) => deliver(key)
  const release = (key: string) => {
    held.delete(key)
    deliver(key)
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
        const data = docs.get(key)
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
    watch(collection, id, fields, onData) {
      const key = `${collection}/${id}`
      const watcher = watchers.get(key) ?? { fields, tell: [] }
      watchers.set(key, watcher)
      watcher.tell.push(onData)
      release(key)
      return () => {
        watcher.tell = watcher.tell.filter((one) => one !== onData)
        if (watcher.tell.length === 0) watchers.delete(key)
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
      return args.filter((doc): doc is FakeDoc => 'key' in doc).map(({ key }) => {
        const data = docs.get(key)
        return { id: key.split('/').at(-1)!, data: () => data && only(data, fieldMask) }
      })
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
