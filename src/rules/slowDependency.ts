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
  | { status: 'unsupported'; reason: 'async' | 'unspecified' }

/** Counts timeout time only. Backoff, cancellation and overall deadlines are outside this scenario. */
export function slowDependencyOf(edge: Pick<ModelEdge, 'props'>): SlowDependency {
  const waiting = callOf(edge)
  if (waiting === 'async') return { status: 'unsupported', reason: 'async' }
  if (waiting === 'unspecified') return { status: 'unsupported', reason: 'unspecified' }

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
  // The total is divided before it is multiplied, so no wrong or endless product is ever worked out.
  if (timeoutMs > Math.floor(Number.MAX_SAFE_INTEGER / attempts)) return { status: 'unknown', attempts, reason: 'overflow' }

  return { status: 'known', attempts, perAttemptTimeoutMs: timeoutMs, totalTimeoutOnlyMs: attempts * timeoutMs }
}
