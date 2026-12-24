import { isRecord } from './guards.ts'
import { readPolicyRecords } from './policyRecords.ts'
import type { CheckRecord } from './policyRecords.ts'
import type { Model } from './types.ts'

/* Adding and removing policy records. A record is never changed in place, and an entry that does not read is never touched. */

/** Whether the diagram's records are a list, or there are none yet. Any other value is kept as it is, so nothing can be added to it. */
export const keepsRecordList = ({ policyRecords }: Pick<Model, 'policyRecords'>): boolean => policyRecords === undefined || Array.isArray(policyRecords)

/** Returns the diagram with a record added at the end, or at a place in the list. The same diagram when the records are not a list or have its id. */
export function addPolicyRecord(model: Model, record: CheckRecord, at?: number): Model {
  if (!keepsRecordList(model)) return model
  const entries = (model.policyRecords ?? []) as readonly unknown[]
  if (entries.some((entry) => isRecord(entry) && entry.id === record.id)) return model
  return { ...model, policyRecords: entries.toSpliced(at ?? entries.length, 0, record) }
}

/** Returns the diagram without a record that reads, and where in the list it was. The same diagram and -1 when no such record reads. */
export function removePolicyRecord(model: Model, id: string): { model: Model; at: number } {
  const record = readPolicyRecords(model.policyRecords).records.find((one) => one.id === id)
  if (record === undefined) return { model, at: -1 }
  const { policyRecords, ...rest } = model
  const entries = policyRecords as readonly unknown[]
  const at = entries.indexOf(record)
  return { model: entries.length === 1 ? rest : { ...rest, policyRecords: entries.toSpliced(at, 1) }, at }
}
