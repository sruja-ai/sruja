import { useState } from 'react'
import { loadSaved, pageStorage } from '../io/storage.ts'
import { comparisonMarks, markedBlocks } from '../canvas/comparisonMarks.ts'
import type { DiagramSummary } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { ComparisonResult } from './ComparisonResult.tsx'
import { CompareDeployed } from './CompareDeployed.tsx'

/**
 * The case for a change, said by the review itself (story 7): the open design against another one in
 * this browser, which is where the proposed design is drawn. The questions the change settles, the
 * ones both designs are asked, and the ones the change takes on — each with its strength and what it
 * is about.
 */

export function CompareDialog() {
  const open = useUi((state) => state.comparing)
  if (!open) return null
  return <CompareForm />
}

/** The saved drawing of a diagram in this browser, or null when it is no longer kept. */
function modelOf(id: string): Model | null {
  return loadSaved(pageStorage()).saved?.diagrams.find((diagram) => diagram.id === id)?.model ?? null
}

function CompareForm() {
  const mine = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const openId = useDiagrams((state) => state.id)
  const listing = useDiagrams((state) => state.listing)
  const mode = useUi((state) => state.compareMode)
  const others = listing.filter((diagram) => diagram.id !== openId)
  // The design picked to compare against: its summary while it is only a name, its drawing once read back.
  // It opens on the design marked on the canvas, if there is one, so the banner leads back to the same comparison.
  const [picked, setPicked] = useState<DiagramSummary | null>(() => others.find((diagram) => diagram.id === useUi.getState().comparisonShown?.otherId) ?? null)
  const [other, setOther] = useState<Model | null>(() => (picked ? modelOf(picked.id) : null))

  const pick = (summary: DiagramSummary) => {
    setPicked(summary)
    setOther(modelOf(summary.id))
  }

  const showOnDiagram = (otherPacks: readonly PackManifest[]) => {
    if (!picked || !other) return
    const ui = useUi.getState()
    const design = { model: other, packs: otherPacks }
    ui.setComparisonShown({ otherId: picked.id, otherName: picked.name, other: design })
    // A difference outside the view would be marked where nobody sees it, so the view moves when one is.
    const marked = markedBlocks(mine, comparisonMarks({ model: mine, packs }, design))
    ui.setShowRequest(marked)
    ui.setComparing(false)
  }

  return (
    <Dialog title="Compare designs" onClose={() => useUi.getState().setComparing(false)}>
      <div className="compare">
        <div className="describe__tabs" role="tablist" aria-label="What to compare against">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'diagrams'}
            className={`describe__tab${mode === 'diagrams' ? ' is-chosen' : ''}`}
            onClick={() => useUi.getState().setComparing(true, 'diagrams')}
          >
            Another diagram
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'deployed'}
            className={`describe__tab${mode === 'deployed' ? ' is-chosen' : ''}`}
            onClick={() => useUi.getState().setComparing(true, 'deployed')}
          >
            What is deployed
          </button>
        </div>

        {mode === 'deployed' ? (
          <CompareDeployed mine={mine} packs={packs} />
        ) : others.length === 0 ? (
          <p className="dialog__text">
            There is no other diagram here yet. Draw the proposed design as its own diagram, and compare against it from here.
          </p>
        ) : (
          <>
            <p className="dialog__text">Pick the design to compare against. See what is drawn differently, and which review questions the change settles, keeps and adds.</p>
            <ul className="compare__picker">
              {others.map((diagram) => (
                <li key={diagram.id}>
                  <button type="button" className={picked?.id === diagram.id ? 'compare__choice is-picked' : 'compare__choice'} onClick={() => pick(diagram)}>
                    {diagram.name}
                  </button>
                </li>
              ))}
            </ul>
            {/* A pick of its own is a result of its own: brought into view from the first, and again for the next pick. */}
            {picked && other && <ComparisonResult key={picked.id} mine={mine} other={other} packs={packs} otherName={picked.name} withDrawing onShow={showOnDiagram} />}
          </>
        )}
      </div>
    </Dialog>
  )
}

