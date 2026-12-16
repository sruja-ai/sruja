import { Map as MapIcon } from 'lucide-react'
import { factsOf } from '../io/systemMap.ts'
import { pathOf } from '../io/systems.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { packRegistry } from '../packs/registry.ts'
import type { Model } from '../model/types.ts'
import { diagramsWithLive, diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { usePacksReady } from '../state/packsReady.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'

const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/** The letter a step shows where an icon would be: the name's first code point, whole, in capitals; "?" when the name says nothing. */
const letterOf = (name: string): string => {
  const first = Array.from(name.trim())[0]
  return first === undefined ? '?' : first.toUpperCase()
}

/** What a step is called: the diagram's name, and how many open questions it asks, said the way the switcher's menu says a count. */
const saidStep = (name: string, questions: number): string =>
  questions === 0 ? name : `${name} · ${questions} open question${questions === 1 ? '' : 's'}`

/**
 * The Map tab folded to a column of icons: the system's initials above, the way down to the diagram
 * on show as one lettered button per level, and the button that opens the whole map again. A column
 * of bare letters cannot be read alone, so every button carries its diagram's name and its open
 * questions in its title and label. Nothing of the tree is here: that stays in the map.
 */
export function MapRail({ onExpand, narrow = false }: { onExpand: () => void; narrow?: boolean }) {
  // The listing changes whenever a diagram is made, named or opened, and the rail reads what is kept again for it.
  const listing = useDiagrams((state) => state.listing)
  void listing
  // The packs being all here is worth saying the counts again (the PR #135 review).
  usePacksReady()
  const openId = useDiagrams((state) => state.id)
  const open = useDiagram((state) => state.model)
  // The way down: the kept diagrams, with the one on screen at its live self, walked up from the open one, root first.
  const diagrams = diagramsWithLive(openId, open, diagramsKept())
  const way = pathOf(openId, diagrams)
  const questionsOf = (diagram: StoredDiagram) => factsOf(diagram, packsOf, diagram.id === openId).questions
  // In a window too narrow for the panel with its names, the button asks for the whole map for this
  // visit (the ask outlives the rail until the visit ends, and the tree is what shows then). In a
  // wider window it works the panel's setting, as it always did.
  const askForMap = () => useUi.getState().setMapByHand(true)

  return (
    <nav className="map-rail" aria-label="System map">
      <SystemSwitcher compact />
      {way.map((diagram) => {
        const said = saidStep(diagram.name, questionsOf(diagram))
        return (
          <button
            type="button"
            key={diagram.id}
            data-id={diagram.id}
            className="map-rail__step"
            title={said}
            aria-label={said}
            aria-current={diagram.id === openId ? 'page' : undefined}
            onClick={() => void useDiagrams.getState().open(diagram.id)}
          >
            {letterOf(diagram.name)}
          </button>
        )
      })}
      <button type="button" className="map-rail__expand" title="Show the map" aria-label="Show the map" onClick={narrow ? askForMap : onExpand}>
        <MapIcon size={16} aria-hidden="true" />
      </button>
    </nav>
  )
}
