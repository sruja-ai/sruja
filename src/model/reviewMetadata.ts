import type { DeployedMemory } from './types.ts'

/** Normalizes the baseline of the last review (roadmap #173): who, when, and the snapshot as text. */
export function cleanReviewBaseline(raw: unknown): { at: string; by: string; snapshot: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Record<string, unknown>
  if (typeof source.at !== 'string' || typeof source.by !== 'string' || typeof source.snapshot !== 'string') return undefined
  // An empty snapshot is kept, not dropped: it is a saved review that cannot be read, which is said,
  // rather than no review at all, which would be taken for "nothing changed" (the second #214 review).
  if (source.at === '' || source.by === '') return undefined
  return { at: source.at, by: source.by, snapshot: source.snapshot }
}

/** Normalizes what repeated imports remember (roadmap #171): identifiers only, shaped. */
export function cleanDeployedMemory(raw: unknown): DeployedMemory | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Record<string, unknown>
  const scope = typeof source.scope === 'string' && source.scope.trim() !== '' ? source.scope : undefined
  if (!scope) return undefined
  const mappings: Record<string, string> = {}
  if (source.mappings && typeof source.mappings === 'object') {
    for (const [key, value] of Object.entries(source.mappings)) {
      if (typeof key === 'string' && key !== '' && typeof value === 'string' && value !== '') mappings[key] = value
    }
  }
  const ignored = Array.isArray(source.ignored) ? source.ignored.filter((one): one is string => typeof one === 'string' && one !== '') : []
  const lastRaw = source.last
  let last: DeployedMemory['last']
  if (lastRaw && typeof lastRaw === 'object') {
    const lastSource = lastRaw as Record<string, unknown>
    if (typeof lastSource.at === 'string' && lastSource.at !== '') {
      last = { at: lastSource.at, unresolved: typeof lastSource.unresolved === 'number' ? lastSource.unresolved : 0, partial: lastSource.partial === true }
    }
  }
  const memory: DeployedMemory = { scope, mappings, ignored, ...(last ? { last } : {}) }
  return memory
}
