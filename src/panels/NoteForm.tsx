import { Lock, LockOpen } from 'lucide-react'
import type { CSSProperties } from 'react'
import { BlockIcon } from '../canvas/icons.tsx'
import { requestRemoval } from '../canvas/remove.ts'
import { iconOf, paletteEntry, typeLabel } from '../packs/resolve.ts'
import { useDiagram } from '../state/store.ts'
import { IconButton } from './IconButton.tsx'
import { DeleteButton } from './DeleteButton.tsx'
import { TextAreaField } from './fields.tsx'

/**
 * A note on its own. Its words are its text, over as many lines as it takes; the same words are
 * written on the canvas itself. Nothing else is asked of it: it is in no layer, opens no other
 * diagram, and has no property of a pack's.
 */
export function NoteForm({ id }: { id: string }) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const packs = useDiagram((state) => state.packs)
  if (!node) return null
  const colour = paletteEntry(packs, node.type)?.colour ?? 'var(--ink-400)'
  const { updateBlock } = useDiagram.getState()

  return (
    <form className="form" onSubmit={(event) => event.preventDefault()}>
      <header className="form__header">
        <span className="form__icon" style={{ '--block': colour } as CSSProperties}>
          <BlockIcon icon={iconOf(packs, node.type)} />
        </span>
        <div className="form__heading">
          <span className="form__kind">{typeLabel(packs, node.type)}</span>
          <span className="form__id">{node.id}</span>
        </div>
        <span className="form__lock">
          <IconButton label={node.locked ? 'Unlock this note' : 'Lock this note in place'} pressed={node.locked === true} onClick={() => updateBlock(id, { locked: !node.locked })}>
            {node.locked ? <Lock size={16} /> : <LockOpen size={16} />}
          </IconButton>
        </span>
      </header>

      <TextAreaField
        label="Text"
        value={node.name}
        placeholder="A question for the review, a decision, a caveat, who owns a part."
        hint="Enter starts a new line. The same words are written on the canvas, and can be changed there too."
        onChange={(text) => updateBlock(id, { name: text })}
      />
      <p className="form__notice">A note stands beside the diagram. Nothing joins to it, and the rules ask nothing about it.</p>

      <DeleteButton label="Delete note" onDelete={() => requestRemoval([id], [])} />
    </form>
  )
}
