import { useEffect, useMemo } from 'react'
import { allMet, checkGoals } from '../challenges/goals.ts'
import { challengeById } from '../challenges/levels.ts'
import type { Challenge, GoalState } from '../challenges/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** The challenge the diagram on screen was opened from, and how it stands against its goals. Null for an ordinary diagram. */
export function useChallengeProgress(): { challenge: Challenge; states: GoalState[] } | null {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const progress = useMemo(() => {
    const challenge = challengeById(model.challenge)
    return challenge ? { challenge, states: checkGoals(challenge, model, packs) } : null
  }, [model, packs])

  // Noted here, and not when the tab is next drawn: the moment the goals are met is the moment they are said so.
  useEffect(() => {
    if (progress) noteCleared(progress.challenge, progress.states)
  }, [progress])

  return progress
}

/** Remembers a challenge as cleared the first time every goal is met, and says so then and not again. */
export function noteCleared(challenge: Challenge, states: readonly GoalState[]): void {
  if (!allMet(states)) return
  if (useUi.getState().markCleared(challenge.id)) useUi.getState().toast('success', `Challenge cleared: ${challenge.name}.`)
}
