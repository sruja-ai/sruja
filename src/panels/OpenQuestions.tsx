import { X } from 'lucide-react'
import { useMemo } from 'react'
import { findingKey } from '../rules/types.ts'
import type { Finding } from '../rules/types.ts'
import { severityLabel } from '../rules/severity.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/*
 * The questions the review asks of the thing whose properties are on screen: its own, compact, with
 * the fix beside each and the x that puts it aside. The answer is given in the review, where every
 * question of the drawing stands together — the link at the foot is the way there.
 */

/** The open questions of one block or connection, at the head of its properties. */
export function OpenQuestions({ targetId }: { targetId: string }) {
  // Read whole and sift afterwards: a selector that sifts makes a new array each read, and the store
  // would take that for a change it never saw coming.
  const findings = useDiagram((state) => state.findings)
  const asked = useMemo(() => findings.filter((finding) => finding.targetId === targetId), [findings, targetId])
  const { setDismissed } = useDiagram.getState()
  const { toast } = useUi.getState()

  if (asked.length === 0) return null

  // Putting one aside is one step, with the way back beside it, the way the review's card does it.
  const putAside = (finding: Finding) => {
    setDismissed([findingKey(finding)], true)
    toast('info', 'Question put aside.', {
      action: { label: 'Undo', run: () => setDismissed([findingKey(finding)], false) },
    })
  }

  return (
    <details key={targetId} className="questions" open={asked.some((finding) => finding.severity === 'high')}>
      <summary className="questions__title">Open questions ({asked.length})</summary>
      <ul className="questions__list">
        {asked.map((finding) => (
          <li key={findingKey(finding)} className={`questions__item is-${finding.severity}`}>
            <span className="questions__severity">{severityLabel(finding.severity)}</span>
            <span className="questions__words">
              <span className="questions__question">{finding.question}</span>
              {finding.suggestion && <span className="questions__hint">{finding.suggestion}</span>}
            </span>
            <button
              type="button"
              className="questions__aside"
              aria-label="Put this question aside"
              title="Put this question aside"
              onClick={() => putAside(finding)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="link-button questions__more" onClick={() => useUi.getState().showReview()}>
        Answer them in the review
      </button>
    </details>
  )
}
