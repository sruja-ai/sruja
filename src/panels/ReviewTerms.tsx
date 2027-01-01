import type { Question } from '../rules/engine.ts'
import { reviewTermsIn } from './reviewGlossary.ts'

/** Plain meanings of the technical words in a question, its reason and its suggestion. Renders nothing when there are none. */
export function ReviewTerms({ question }: { question: Question }) {
  const terms = reviewTermsIn([question.question, question.why, question.suggestion ?? ''].join('\n'))
  if (terms.length === 0) return null
  return (
    <dl className="finding__terms">
      {terms.map(({ term, meaning }) => (
        <div key={term}>
          <dt>{term}:</dt> <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  )
}
