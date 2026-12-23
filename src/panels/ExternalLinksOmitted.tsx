import { useDiagrams } from '../state/diagrams.ts'

/** Says that links to outside records are not in the copy being sent. Shown only when there are some to leave out. */
export function ExternalLinksOmitted() {
  const some = useDiagrams((state) => state.shareHasExternalLinks())
  if (!some) return null
  return <p className="dialog__text">Links to outside records are left out of the shared copy.</p>
}
