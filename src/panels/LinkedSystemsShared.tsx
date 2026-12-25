import { useDiagrams } from '../state/diagrams.ts'

/** Says what a shared copy does with the links to other teams' systems. Shown only when there are some. */
export function LinkedSystemsShared() {
  const some = useDiagrams((state) => state.shareHasLinkedSystems())
  if (!some) return null
  return <p className="dialog__text">Some blocks stand for other teams’ systems. A team link keeps those links, without the systems’ names. A share link and a downloaded copy leave them out.</p>
}
