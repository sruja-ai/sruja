import { finishEditing, focusStays } from '../focusedItem.ts'
import { useRef, useState } from 'react'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'

/**
 * The rename box opens with the focus and the whole name selected, so typing replaces it. Selecting
 * alone does not give the focus in every browser, and without the focus the first letter would go
 * to the page instead.
 */
const takeFocus = (input: HTMLInputElement | null) => {
  input?.focus()
  input?.select()
}

type RenameBoxProps = {
  id: string
  name: string
  /** What the thing being renamed is, for screen readers. */
  label: string
}

/** The box a name is typed in. Enter, or clicking elsewhere, saves; Escape drops what was typed since the last save, which a switch to another browser tab also makes. */
export function RenameBox({ id, name, label }: RenameBoxProps) {
  const [draft, setDraft] = useState(name)
  const discarded = useRef(false)

  const save = () => {
    const next = draft.trim()
    if (!discarded.current && next !== '' && next !== name) useDiagram.getState().updateBlock(id, { name: next })
  }
  const close = () => {
    save()
    useUi.getState().setRenaming(null)
  }

  return (
    <input
      id={`rename-${id}`}
      className="block__rename nodrag nopan"
      value={draft}
      ref={takeFocus}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      // Told that the focus left because the page is going away or out of sight, the name is written and the box stays.
      onBlur={(event) => (focusStays(event) ? save() : close())}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') finishEditing(event.currentTarget)
        if (event.key === 'Escape') {
          discarded.current = true
          finishEditing(event.currentTarget)
        }
      }}
    />
  )
}
