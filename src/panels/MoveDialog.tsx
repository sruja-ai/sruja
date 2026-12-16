import { useState } from 'react'
import { childOfBlock, descendantIds, pathOf } from '../io/systems.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/*
 * The choosing of a new place for a diagram (the systems change, phase 5B): a system, then a block
 * of that system that can take it. The migration report offers it for a standalone diagram, and the
 * system switcher offers it later for a system of one. A block that already has an inside takes
 * nobody new, and the moving tree's own blocks are not offered; what the keeper refuses is said in
 * a word by the move itself, and the choosing stays open to try again.
 */

/** One block that can take the moving tree: the diagram it stands in, and the block itself. */
type FreeBlock = { diagramId: string; blockId: string; blockName: string; path: string }

export function MoveDialog({ chosenSystemId: given }: { chosenSystemId?: string } = {}) {
  const moving = useUi((state) => state.movingInto)
  const viewOnly = useUi((state) => state.viewOnly)
  const presenting = useUi((state) => state.presenting)
  const listing = useDiagrams((state) => state.listing)
  const all = keptSaved(listing)
  const systems = all.systems
  const kept = all.diagrams
  const [picked, setPicked] = useState<string | null>(null)
  if (moving === null) return null

  // The blocks that go with the moving tree: every block of every diagram of it. They are not
  // offered, for the tree would be moved inside itself.
  const movingTree = [moving.childId, ...descendantIds(moving.childId, kept)]
  const movingIds = new Set(movingTree)
  const movingBlockIds = new Set(
    movingTree.flatMap((id) => kept.find((diagram) => diagram.id === id)?.model.nodes.map((node) => node.id) ?? []),
  )
  const close = () => useUi.getState().setMovingInto(null)
  const choose = async (diagramId: string, blockId: string) => {
    // A refusal is said in a word by the move itself; the choosing stays open to try another place.
    if (await useDiagrams.getState().setChildBlock(moving.childId, diagramId, blockId)) close()
  }

  const changing = viewOnly || presenting !== null
  const at = given ?? picked
  const chosen = at === null ? undefined : systems[at]
  const mineId = kept.find((diagram) => diagram.id === moving.childId)?.systemId
  const mine = mineId === undefined ? undefined : systems[mineId]
  // The systems to move into: those other than the one the moving tree stands in now.
  const others = Object.values(systems).filter((system) => system.id !== mine?.id)

  /** The blocks of the chosen system that can take the tree, by the way from the top to each. */
  const free = (): FreeBlock[] => {
    if (chosen === undefined) return []
    const members = kept.filter((diagram) => diagram.systemId === chosen.id)
    return members.flatMap((diagram) => {
      const path = pathOf(diagram.id, kept)
        .map((one) => one.name)
        .join(' › ')
      return diagram.model.nodes
        .filter((node) => !movingIds.has(diagram.id) && !movingBlockIds.has(node.id) && childOfBlock(diagram.id, node.id, kept) === undefined)
        .map((node) => ({ diagramId: diagram.id, blockId: node.id, blockName: node.name, path }))
    })
  }
  const blocks = changing ? [] : free()

  return (
    <div className="move" role="dialog" aria-modal="true" aria-label="Move into a system">
      <h2 className="move__title">Move into a system</h2>
      {changing ? (
        <p className="move__empty">Nothing can be moved while what is on screen cannot be changed.</p>
      ) : chosen === undefined ? (
        others.length === 0 ? (
          <p className="move__empty">No other system is kept in this browser. Make one, and its blocks can take this tree.</p>
        ) : (
          <>
            <p className="move__lead">Move &ldquo;{kept.find((diagram) => diagram.id === moving.childId)?.name ?? 'this diagram'}&rdquo; and everything beneath it into:</p>
            <ul className="move__systems">
              {others.map((system) => (
                <li key={system.id}>
                  <button type="button" className="move__system" onClick={() => setPicked(system.id)}>
                    {system.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      ) : (
        <>
          <p className="move__lead">
            A block of &ldquo;{chosen.name}&rdquo; with nothing inside it takes the tree, and everything beneath it.
          </p>
          {blocks.length === 0 ? (
            <p className="move__empty">No free block in this system.</p>
          ) : (
            <ul className="move__blocks">
              {blocks.map((block) => (
                <li key={`${block.diagramId}:${block.blockId}`}>
                  <button type="button" className="move__block" onClick={() => void choose(block.diagramId, block.blockId)}>
                    <span className="move__block-name">{block.blockName}</span>
                    <span className="move__path">{block.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="link-button" onClick={() => setPicked(null)}>
            Another system
          </button>
        </>
      )}
      <button type="button" className="button" onClick={close}>
        Cancel
      </button>
    </div>
  )
}
