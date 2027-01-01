import type { MaturityRow } from '../model/maturityProgress.ts'
import { isRecord } from '../model/guards.ts'
import { localHistoryTransaction } from './localVersions.ts'

export type AssessmentSnapshot = {
  id: string
  at: number
  revision: string
  rows: MaturityRow[]
}

function validRow(row: unknown): row is MaturityRow {
  return isRecord(row) && typeof row.name === 'string' && typeof row.designed === 'boolean'
    && typeof row.summary === 'string' && Array.isArray(row.records) && row.records.length <= (row.designed ? 3 : 0)
    && row.records.every(note => typeof note === 'string' && note.trim() && note.length <= 1200)
}

export function validHistory(items: unknown): items is AssessmentSnapshot[] {
  return Array.isArray(items) && items.every(item => isRecord(item)
    && typeof item.id === 'string' && item.id.length > 0 && typeof item.at === 'number' && Number.isFinite(new Date(item.at).getTime())
    && typeof item.revision === 'string' && /^sha256:[a-f0-9]{64}$/.test(item.revision)
    && Array.isArray(item.rows) && item.rows.length === 3 && item.rows.every(validRow)
    && item.rows.map(row => row.name).sort().join('|') === 'Components|Connections|Scenarios')
}

export class HistoryConflict extends Error {}

/** The head check and write share a transaction, including when clearing this diagram's history. */
export function maturityHistory(id: string, write?: { expected?: string; entry: AssessmentSnapshot | null }) {
  return localHistoryTransaction<AssessmentSnapshot[]>(write ? 'readwrite' : 'readonly', (store, result) => {
    const key = ['maturity', id]
    const read = store.get(key)
    read.onsuccess = () => {
      const rows: unknown = read.result === undefined ? [] : read.result
      if (!id || !validHistory(rows) || (write?.entry && !validHistory([write.entry]))) {
        store.transaction.abort()
        return
      }
      if (!write) return result(rows)
      if (rows[0]?.id !== write.expected) {
        result(rows)
        return
      }
      if (!write.entry) {
        store.delete(key)
        return result([])
      }
      const next = [write.entry, ...rows]
      store.put(next, key)
      result(next)
    }
  }).then(rows => {
    if (write && rows[0]?.id !== write.entry?.id) throw new HistoryConflict()
    return rows
  })
}
