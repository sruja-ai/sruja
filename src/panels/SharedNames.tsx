import { useT } from '../i18n/useT.ts'
import { sharedCommentCount, sharedDecisionCount } from '../state/diagramShare.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'

/**
 * Says what the copy being sent carries that a sender may not want to: commenters, owners, those responsible,
 * decisions with their prose and ADR links, and with `includeEvidence` those in the evidence and decisions about
 * policy checks. Shown only when there are some.
 */
export function SharedNames({ includeEvidence }: { includeEvidence: boolean }) {
  const t = useT()
  const model = useDiagram((state) => state.model)
  const comments = useDiagrams((state) => sharedCommentCount(state.id, model))
  const decisions = useDiagrams((state) => sharedDecisionCount(state.id, model))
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
      {decisions > 0 && <p className="dialog__text">{t('share.decisions')}</p>}
      {whose.length > 0 && <p className="dialog__text">The names of {new Intl.ListFormat('en-GB').format(whose)} go with the link.</p>}
    </>
  )
}
