import type { ShareDb, ShareDoc } from '../src/shareRecords.ts'

/*
 * The version methods run against a fake db, so these run without an emulator. The fake keeps every document in one
 * map keyed by its whole path: `runTransaction` applies `tx.set` and `tx.delete` to that map right away, and
 * `collectionGroup` scans every collection path that ends in the name.
 */

/** A fake doc carries the whole path it was made for, which the ShareDoc face does not speak of. */
type FakeDoc = ShareDoc & { key: string }

/** A fake db. `txGot` — when given — collects the whole path of every doc a transaction read through `tx.get`. */
export function aFakeDb(txGot?: string[]): ShareDb {
  const docs = new Map<string, Record<string, unknown>>()
  /** Every document of one collection path, keyed by its last path segment. */
  const under = (path: string) =>
    [...docs.entries()]
      .filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
      .map(([key, data]) => ({ id: key.slice(path.length + 1), data }))
  const matches = (data: Record<string, unknown>, field: string, op: string, value: unknown) => {
    const kept = data[field]
    if (op === '==') return kept === value
    if (typeof kept !== 'number' || typeof value !== 'number') return false
    if (op === '<') return kept < value
    if (op === '<=') return kept <= value
    if (op === '>') return kept > value
    if (op === '>=') return kept >= value
    return false
  }
  const only = (data: Record<string, unknown>, fields: string[]) => {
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
        return data === undefined ? { exists: false } : { exists: true, data: () => data }
      },
      async set(data: Record<string, unknown>) {
        docs.set(key, data)
      },
      async delete() {
        docs.delete(key)
      },
    }
  }

  const db: ShareDb = {
    collection(name: string) {
      return {
        doc: (id: string) => makeDoc(name, id),
        async get() {
          return { docs: under(name).map(({ id, data }) => ({ id, data: () => data })) }
        },
        select(...fields: string[]) {
          return {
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
        },
        where: (field: string, op: string, value: unknown) => ({
          async get() {
            return {
              docs: under(name)
                .filter(({ data }) => matches(data, field, op, value))
                .map(({ id, data }) => ({ id, data: () => data })),
            }
          },
        }),
      }
    },
    collectionGroup(name: string) {
      return {
        where: (field: string, op: string, value: unknown) => ({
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
    async runTransaction(fn) {
      return fn({
        // Reads go through here like the writes do: the fake applies the writes to `docs` at once, so a read in the
        // same transaction sees what an earlier write in it put down — the way a transaction reads its own writes.
        get: async (doc) => {
          const key = (doc as FakeDoc).key
          txGot?.push(key)
          const data = docs.get(key)
          return data === undefined ? { exists: false } : { exists: true, data: () => data }
        },
        set: async (doc, data) => {
          docs.set((doc as FakeDoc).key, data)
        },
        delete: async (doc) => {
          docs.delete((doc as FakeDoc).key)
        },
      })
    },
  }
  return db
}
