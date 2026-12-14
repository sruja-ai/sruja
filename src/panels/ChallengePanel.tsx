import { Circle, CircleCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { openSample } from '../canvas/focus.ts'
import { allMet, checkGoals } from '../challenges/goals.ts'
import { challengeById, nextChallenge } from '../challenges/levels.ts'
import { challengeSample } from '../challenges/open.ts'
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

/** The challenge of the diagram on screen: what it is about, what is left to do, and why it matters once it is done. */
export function ChallengePanel() {
  const progress = useChallengeProgress()
  const flow = useReactFlow()
  // How many hints of which challenge are on show: a new challenge starts with none of them.
  const [hints, setHints] = useState<{ of: string; shown: number }>({ of: '', shown: 0 })
  const cleared = allMet(progress?.states ?? [])
  const shown = hints.of === (progress?.challenge.id ?? '') ? hints.shown : 0

  if (!progress) return null
  const { challenge, states } = progress
  const next = nextChallenge(challenge.id)

  return (
    <div className="challenge">
      <header className="challenge__header">
        <h2 className="challenge__title">{challenge.name}</h2>
        <p className="challenge__brief">{challenge.brief}</p>
      </header>

      <h3 className="challenge__heading">You'll learn</h3>
      <p className="challenge__learn">{challenge.learn.join(' · ')}</p>

      <h3 className="challenge__heading">Goals</h3>
      <ul className="challenge__goals">
        {states.map(({ goal, met }) => (
          <li key={goal.label} className={met ? 'challenge__goal is-met' : 'challenge__goal'}>
            {met ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
            <span className="challenge__label">{goal.label}</span>
            <span className="challenge__state">{met ? 'Done' : 'Not yet'}</span>
          </li>
        ))}
      </ul>

      {shown < challenge.hints.length && (
        <button type="button" className="button challenge__hint-button" onClick={() => setHints({ of: challenge.id, shown: shown + 1 })}>
          Show a hint
        </button>
      )}
      {challenge.hints.slice(0, shown).map((hint) => (
        <p key={hint} className="challenge__hint">
          {hint}
        </p>
      ))}

      {cleared && (
        <div className="challenge__cleared-block">
          <h3 className="challenge__heading">Challenge cleared</h3>
          <p className="challenge__debrief">{challenge.debrief}</p>
          {next && (
            <button type="button" className="button button--primary" onClick={() => openSample(challengeSample(next), flow)}>
              Next: {next.name}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
