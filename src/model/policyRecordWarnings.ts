/**
 * Returns a warning for each policy record that does not read. The reader is loaded only for a diagram that has records,
 * so it is not in the first load of the app. When it cannot be loaded the diagram still opens, and the warning says so.
 */
export async function policyRecordWarnings(raw: unknown): Promise<readonly string[]> {
  if (raw === undefined) return []
  try {
    return (await import('./policyRecords.ts')).readPolicyRecords(raw).warnings
  } catch {
    return ['The evidence and decisions about policy checks could not be checked, because a part of the app did not load. They are kept.']
  }
}
