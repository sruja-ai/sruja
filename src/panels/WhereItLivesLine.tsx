import { Link2 } from 'lucide-react'
import { downloadDiagram } from '../io/importExport.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { copyLinkToHere } from '../state/linkToHere.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { openVersionAt } from './linkOpen.ts'
import type { WhereItLivesAct } from './whereItLives.ts'
import { useWhereItLives } from './whereItLives.ts'

/** The quiet line of the top bar: where the open diagram is kept, what can be done about it, and the link to here. */
export function WhereItLivesLine({ compact = false }: { compact?: boolean }) {
  const name = useDiagrams((state) => state.name)
  const chosen = useUi((state) => state.selected.nodes)
  const { said, label, origin, head } = useWhereItLives()

  // The click goes where the words point: every one to a place that already exists.
  const doAct = (act: Exclude<WhereItLivesAct, 'library'>) => {
    if (act === 'save') void useDiagrams.getState().save()
    else if (act === 'download') downloadDiagram(useDiagram.getState().model, name)
    else if (act === 'latest' && origin !== null && head !== null) void openVersionAt(origin.share, head.version, head.landing)
    else useUi.getState().setSharing(true)
  }

  return (
    <span className="topbar__line-row">
      {(() => {
        const { act } = said
        return act === 'library' ? (
          <span className="topbar__line" title={said.words}>
            {compact ? said.compact ?? said.words : said.words}
          </span>
        ) : (
          <button type="button" className="topbar__line" title={said.title} onClick={() => doAct(act)}>
            {said.words}
          </button>
        )
      })()}
      <button type="button" className="topbar__line-icon" aria-label={label} title={label} onClick={() => void copyLinkToHere(chosen.length === 1 ? chosen[0] : undefined)}>
        <Link2 size={12} aria-hidden="true" />
      </button>
    </span>
  )
}
