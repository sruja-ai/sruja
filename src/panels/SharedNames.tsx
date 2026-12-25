import { useDiagrams } from '../state/diagrams.ts'

/**
 * Says whose names are in the copy being sent: owners, those responsible, and with `includeEvidence` those in the evidence
 * and decisions about policy checks. Shown only when there are some.
 */
export function SharedNames({ includeEvidence }: { includeEvidence: boolean }) {
  const owners = useDiagrams((state) => state.shareNamesOwners())
  const responsible = useDiagrams((state) => state.shareNamesResponsible())
  const inRecords = useDiagrams((state) => state.shareNamesInPolicyRecords()) && includeEvidence
  const whose = [owners && 'owners', responsible && 'those responsible', inRecords && 'people in the evidence and decisions about policy checks'].filter((one) => one !== false)
  if (whose.length === 0) return null
  return <p className="dialog__text">The names of {new Intl.ListFormat('en-GB').format(whose)} go with the link.</p>
}
