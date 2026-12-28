import { callOf } from '../model/connections.ts'
import type { ModelEdge } from '../model/types.ts'

/** A single hop under the assumption that every configured attempt exhausts its timeout. */
export type SlowDependency =
  | { status: 'known'; attempts: number; perAttemptTimeoutMs: number; totalTimeoutOnlyMs: number }
  | { status: 'no-timeout'; attempts: number }
  | {
      status: 'unknown'
      attempts: number | null
      reason: 'timeout-missing' | 'timeout-invalid' | 'retries-missing' | 'retries-invalid' | 'overflow'
    }
  | { status: 'unsupported'; reason: 'async' | 'unspecified' | 'units' | 'semantics' | 'deadline' }

/** Counts timeout time only. Backoff, cancellation and overall deadlines are outside this scenario. */
export function slowDependencyOf(edge: Pick<ModelEdge, 'props'>): SlowDependency {
  const waiting = callOf(edge)
  if (waiting === 'async') return { status: 'unsupported', reason: 'async' }
  if (waiting === 'unspecified') return { status: 'unsupported', reason: 'unspecified' }

  // Imported annotations can contradict the core pack's units or count the first call.
  const { timeoutUnit, retrySemantics, deadlineMs, deadlineUnit } = edge.props
  if (timeoutUnit != null && timeoutUnit !== 'ms') return { status: 'unsupported', reason: 'units' }
  if (retrySemantics != null && retrySemantics !== 'after-initial') return { status: 'unsupported', reason: 'semantics' }
  if (deadlineMs != null && (typeof deadlineMs !== 'number' || !Number.isSafeInteger(deadlineMs) || deadlineMs < 0 ||
    (deadlineUnit != null && deadlineUnit !== 'ms'))) return { status: 'unsupported', reason: 'deadline' }

  // The scenario needs an explicit retry count, even when that count is zero.
  const retries = edge.props.retries
  if (retries == null) return { status: 'unknown', attempts: null, reason: 'retries-missing' }
  if (typeof retries !== 'number' || !Number.isInteger(retries) || retries < 0) {
    return { status: 'unknown', attempts: null, reason: 'retries-invalid' }
  }
  const attempts = retries + 1
  if (!Number.isSafeInteger(attempts)) return { status: 'unknown', attempts: null, reason: 'overflow' }

  const timeoutMs = edge.props.timeoutMs
  if (timeoutMs == null) return { status: 'unknown', attempts, reason: 'timeout-missing' }
  // Zero disables the per-attempt timeout.
  if (timeoutMs === 0) return { status: 'no-timeout', attempts }
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs < 0) {
    return { status: 'unknown', attempts, reason: 'timeout-invalid' }
  }
  const totalTimeoutOnlyMs = attempts * timeoutMs
  if (totalTimeoutOnlyMs > Number.MAX_SAFE_INTEGER) return { status: 'unknown', attempts, reason: 'overflow' }

  return { status: 'known', attempts, perAttemptTimeoutMs: timeoutMs, totalTimeoutOnlyMs }
}

export type TimeoutTrace = Extract<SlowDependency, { status: 'known' }>

/** Assumes back-to-back attempts and cancellation when the remaining budget runs out. */
export function withinDeadline(trace: TimeoutTrace, remainingMs: number | null) {
  const elapsed = Math.min(remainingMs ?? Infinity, trace.totalTimeoutOnlyMs)
  const stopped = elapsed < trace.totalTimeoutOnlyMs
  const attempts = stopped ? Math.min(trace.attempts, Math.ceil(elapsed / trace.perAttemptTimeoutMs)) : trace.attempts
  return { elapsed, attempts, stopped }
}

type Hop = { edge: ModelEdge; result: SlowDependency; loop: boolean }

/** Explore possible callers and callees separately. A join is not a cycle. Bound both recursion and output. */
export function connectedCalls(selected: ModelEdge, edges: readonly ModelEdge[], direction: 'callers' | 'callees') {
  const incoming = direction === 'callers'
  const byBlock = new Map<string, ModelEdge[]>()
  for (const edge of edges) {
    const id = incoming ? edge.to : edge.from
    const group = byBlock.get(id)
    if (group) group.push(edge)
    else byBlock.set(id, [edge])
  }
  const path = new Set([selected.from, selected.to])
  const seen = new Set<string>()
  const hops: Hop[] = []
  let truncated = false
  function visit(id: string) {
    if (seen.has(id)) return
    seen.add(id)
    for (const edge of byBlock.get(id) ?? []) {
      if (hops.length >= 12) {
        truncated = true
        return
      }
      const next = incoming ? edge.from : edge.to
      const result = slowDependencyOf(edge)
      const loop = callOf(edge) === 'sync' && path.has(next)
      hops.push({ edge, result, loop })
      if (loop || result.status !== 'known' || edge.props.deadlineMs != null) continue
      path.add(next)
      visit(next)
      path.delete(next)
    }
  }
  if (slowDependencyOf(selected).status === 'known') visit(incoming ? selected.from : selected.to)
  return { hops, truncated }
}
