import { Pencil, Trash } from 'lucide-react'
import type { CSSProperties } from 'react'
import { CUSTOM_BLOCK_LIMIT } from '../model/defaults.ts'
import { plural } from '../model/summary.ts'
import type { Model } from '../model/types.ts'
import { iconOf } from '../packs/resolve.ts'
import type { PaletteEntry, PackManifest } from '../packs/types.ts'
import { changeIdOf, removeIdOf, SHEET_IDS } from './customBlockDraft.ts'
import { kindLabelOf } from './customBlocks.ts'
import { CustomBlockIcon } from './CustomBlockIcon.tsx'
import { IconButton } from './IconButton.tsx'

/**
 * The block types the drawing defines, each to change or remove, and the way to add one. Removing a type that
 * blocks on the canvas are drawn with asks what happens to them.
 */
export function CustomBlockList({
  defined,
  model,
  packs,
  asking,
  removeTrouble,
  onAdd,
  onChange,
  onRemove,
  onKeep,
  onRemoveWith,
}: {
  defined: readonly PaletteEntry[]
  model: Model
  packs: readonly PackManifest[]
  /** The type whose removal is being asked about. */
  asking: string | null
  /** Why removing a type with its blocks was refused, when shown inside the dialog. */
  removeTrouble?: string | null
  onAdd: () => void
  onChange: (entry: PaletteEntry) => void
  /** Asks what to do with the blocks drawn with the type. A type none is drawn with is removed at once. */
  onRemove: (entry: PaletteEntry) => void
  /** Keeps the type: the question is put away. */
  onKeep: () => void
  /** Removes the type, with its blocks or leaving them as plain blocks of the kind they extended. */
  onRemoveWith: (type: string, withBlocks: 'plain' | 'blocks') => void
}) {
  const full = defined.length >= CUSTOM_BLOCK_LIMIT
  return (
    <div className="custom-blocks">
      {defined.length === 0 && <p className="dialog__text">This drawing defines no block types of its own.</p>}
      {defined.length > 0 && (
        <ul className="custom-blocks__list">
          {defined.map((entry) => {
            const drawn = model.nodes.filter((node) => node.type === entry.type).length
            return (
              <li key={entry.type} className="custom-blocks__row">
                <span className="palette__icon" style={{ '--block': entry.colour } as CSSProperties} aria-hidden="true">
                  <CustomBlockIcon icon={iconOf(packs, entry.type)} />
                </span>
                <span className="custom-blocks__name">{entry.label}</span>
                {entry.extends && <span className="custom-blocks__kind">{kindLabelOf(packs, entry.extends)}</span>}
                <span className="custom-blocks__actions">
                  <IconButton id={changeIdOf(entry.type)} label={`Change ${entry.label}`} onClick={() => onChange(entry)}>
                    <Pencil size={14} />
                  </IconButton>
                  <IconButton id={removeIdOf(entry.type)} label={`Remove ${entry.label}`} onClick={() => onRemove(entry)}>
                    <Trash size={14} />
                  </IconButton>
                </span>
                {asking === entry.type && (
                  <span className="custom-blocks__ask" role="status">
                    {removeTrouble ? removeTrouble : `${plural(drawn, 'block')} on the canvas ${drawn === 1 ? 'uses' : 'use'} this type.`}
                    <button type="button" className="link-button" onClick={() => onRemoveWith(entry.type, 'blocks')}>
                      Take them away with it
                    </button>
                    <button type="button" className="link-button" onClick={() => onRemoveWith(entry.type, 'plain')}>
                      Leave them as plain blocks
                    </button>
                    <button type="button" className="link-button" onClick={onKeep}>
                      Keep the type
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="custom-blocks__tools">
        <button
          type="button"
          id={SHEET_IDS.add}
          className="button button--primary"
          disabled={full}
          aria-describedby={full ? `${SHEET_IDS.add}-hint` : undefined}
          onClick={onAdd}
        >
          Add a block type
        </button>
        {full && (
          <span className="field__hint" id={`${SHEET_IDS.add}-hint`}>
            This drawing has {CUSTOM_BLOCK_LIMIT} block types, the most it can have. Remove one to add another.
          </span>
        )}
      </div>
    </div>
  )
}
