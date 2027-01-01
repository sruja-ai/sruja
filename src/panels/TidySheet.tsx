import { useState } from 'react'
import { isNote } from '../model/notes.ts'
import type { TidyDirection } from '../model/tidy.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * What stands between the person and a tidied drawing (spec 09): the direction, what will move, and
 * the word on it that locked blocks and notes stay where they are. Nothing has moved until Tidy is
 * pressed, and one undo step puts everything back.
 */

const DIRECTIONS: readonly { value: TidyDirection; label: string; hint: string }[] = [
  { value: 'right', label: 'Left to right', hint: 'The usual reading of a request as it travels' },
  { value: 'down', label: 'Top to bottom', hint: 'For a tall page, or a story told step by step' },
]

export function TidySheet() {
  const open = useUi((state) => state.tidying)
  if (!open) return null
  return <TidyForm />
}

function TidyForm() {
  const model = useDiagram((state) => state.model)
  const selected = useUi((state) => state.selected.nodes)
  const tidy = useDiagram((state) => state.tidy)
  const [direction, setDirection] = useState<TidyDirection>('right')
  const [working, setWorking] = useState(false)

  const usingSelection = selected.length >= 2
  const moving = model.nodes.filter((node) => !isNote(node) && !node.locked && (!usingSelection || selected.includes(node.id)))
  const blocks = moving.filter((node) => node.type !== 'group').length
  const groups = moving.filter((node) => node.type === 'group').length
  const scope = usingSelection
    ? `${blocks} of the blocks selected${groups > 0 ? `, and ${groups} ${groups === 1 ? 'group' : 'groups'} they are in` : ''}`
    : groups > 0
      ? `${blocks} block${blocks === 1 ? '' : 's'} in ${groups} ${groups === 1 ? 'group' : 'groups'}`
      : `${blocks} block${blocks === 1 ? '' : 's'}`

  const run = async () => {
    setWorking(true)
    try {
      // With blocks selected, only those are laid out; the store says so when the layout could not be made.
      await tidy(direction, usingSelection ? selected : undefined)
    } finally {
      setWorking(false)
    }
    useUi.getState().setTidying(false)
  }

  return (
    <Dialog title="Tidy diagram" onClose={() => useUi.getState().setTidying(false)}>
      <div className="tidy">
        <p className="dialog__text">{scope} will move, laid out along their connections.</p>
        <fieldset className="tidy__directions">
          <legend className="field__label">The direction</legend>
          {DIRECTIONS.map((one) => (
            <label key={one.value} className="tidy__direction">
              <input
                type="radio"
                name="tidy-direction"
                value={one.value}
                checked={direction === one.value}
                onChange={() => setDirection(one.value)}
              />
              <span className="tidy__direction-label">{one.label}</span>
              <span className="tidy__direction-hint">{one.hint}</span>
            </label>
          ))}
        </fieldset>
        <p className="dialog__text">Locked blocks and notes stay where they are.</p>
        <div className="dialog__actions">
          <button type="button" className="button button--quiet" disabled={working} onClick={() => useUi.getState().setTidying(false)}>
            Cancel
          </button>
          <button type="button" className="button button--primary" disabled={working} onClick={() => void run()}>
            {working ? 'Tidying…' : 'Tidy'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
