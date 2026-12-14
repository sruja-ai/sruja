import { CHALLENGES } from '../challenges/levels.ts'
import type { Challenge } from '../challenges/types.ts'

/** The challenges, one button each: its number, its name, what it teaches, and a mark once it is cleared. */
export function ChallengeList({ cleared, onOpen }: { cleared: readonly string[]; onOpen: (challenge: Challenge) => void }) {
  return (
    <ul className="samples">
      {CHALLENGES.map((challenge, index) => (
        <li key={challenge.id} className="sample">
          <button type="button" className="sample__open" onClick={() => onOpen(challenge)}>
            <span className="sample__name">
              {index + 1}. {challenge.name}
              {cleared.includes(challenge.id) && (
                <>
                  {' '}
                  <span className="challenge__cleared">Cleared</span>
                </>
              )}
            </span>
            <span className="sample__detail">{challenge.learn.join(' · ')}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
