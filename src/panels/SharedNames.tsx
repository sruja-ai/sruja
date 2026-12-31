import { sharedCommentCount } from '../state/diagramShare.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'

/**
 * Says whose names are in the copy being sent: commenters, owners, those responsible, and with `includeEvidence` those in the evidence
 * and decisions about policy checks. Shown only when there are some.
 */
export function SharedNames({ includeEvidence }: { includeEvidence: boolean }) {
  const model = useDiagram((state) => state.model)
  const comments = useDiagrams((state) => sharedCommentCount(state.id, model))
  const owners = useDiagrams((state) => state.shareNamesOwners())
  const responsible = useDiagrams((state) => state.shareNamesResponsible())
  const inRecords = useDiagrams((state) => state.shareNamesInPolicyRecords()) && includeEvidence
  const whose = [owners && 'owners', responsible && 'those responsible', inRecords && 'people in the evidence and decisions about policy checks'].filter((one) => one !== false)
  return (
    <>
      {comments > 0 && (
        <p className="dialog__text">
          {comments} {comments === 1 ? 'comment goes' : 'comments go'} with the link. A comment carries the name of whoever wrote it.
        </p>
      )}
      {whose.length > 0 && <p className="dialog__text">The names of {new Intl.ListFormat('en-GB').format(whose)} go with the link.</p>}
    </>
  )
}
