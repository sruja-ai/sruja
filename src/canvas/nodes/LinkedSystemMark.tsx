import { Building2 } from 'lucide-react'
import { useLayoutEffect } from 'react'
import { useLinkedSystemNames } from '../../state/linkedSystemNames.ts'
import { openLinkedSystem } from '../../state/openLinkedSystem.ts'
import { useUi } from '../../state/ui.ts'
import '../linked-system-mark.css'

/** The mark on a block that stands for another team's published system: the team when this person may see it. A press opens the system. */
export function LinkedSystemMark({ id, link }: { id: string; link: string }) {
  const known = useLinkedSystemNames((state) => state.names[link])
  const isOpening = useLinkedSystemNames((state) => state.opening === link)
  const refresh = useLinkedSystemNames((state) => state.tryAgain)
  const isPresenting = useUi((state) => state.presenting !== null)
  useLayoutEffect(() => void refresh(), [refresh, link])

  const team = known?.team || 'Another team'
  const said = known ? `Stands for “${known.title || 'Untitled system'}”, a published system of ${known.team || 'another team'}` : 'Stands for a published system of another team'
  const words = (
    <>
      <Building2 size={11} aria-hidden="true" />
      <span className="block__system-team">{isOpening ? 'Opening…' : team}</span>
    </>
  )
  // Opening another diagram would end the talk.
  if (isPresenting) return <span className="block__system" title={said}>{words}</span>
  return (
    <button
      type="button"
      className="block__system nodrag"
      title={`${said}. Open it.`}
      aria-label={`${said}. Open it.`}
      aria-disabled={isOpening}
      onClick={(event) => {
        // The block under the mark must not take the click as well.
        event.stopPropagation()
        void openLinkedSystem(link, id)
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // The canvas library would have the block act on these keys too.
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      }}
    >
      {words}
    </button>
  )
}
