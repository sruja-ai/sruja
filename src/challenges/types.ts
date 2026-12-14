import type { Model } from '../model/types.ts'
import type { Condition } from '../rules/conditions.ts'

/**
 * One thing a challenge asks of a drawing. A quiet goal waits for a rule of core to stop asking;
 * a has goal waits for something to be in the drawing, so the thing the challenge is about cannot
 * be taken away instead of put right.
 */
export type Goal =
  | { kind: 'quiet'; label: string; ruleId: string }
  | { kind: 'hasBlock'; label: string; type: string; atLeast?: number; when?: Condition }
  | { kind: 'hasConnection'; label: string; from: string; to: string; when?: Condition }

/** A small drawing to improve until its questions stop: what to learn, what to reach, and why it matters. */
export type Challenge = {
  id: string
  name: string
  brief: string
  learn: readonly string[]
  goals: readonly Goal[]
  hints: readonly string[]
  debrief: string
  start: () => Model
}

/** One goal of a challenge, and whether the drawing meets it yet. */
export type GoalState = { goal: Goal; met: boolean }
