import { useDiagrams } from '../state/diagrams.ts'

/** Says that the names of owners and of who is responsible are in the copy being sent. Shown only when there are some. */
export function SharedNames() {
  const owners = useDiagrams((state) => state.shareNamesOwners())
  const responsible = useDiagrams((state) => state.shareNamesResponsible())
  if (!owners && !responsible) return null
  const whose = [owners && 'owners', responsible && 'those responsible'].filter(Boolean).join(' and ')
  return <p className="dialog__text">The names of {whose} go with the link.</p>
}
