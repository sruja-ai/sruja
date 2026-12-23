import type { CSSProperties } from 'react'
import { BLOCK_COLOURS } from './customBlocks.ts'
import { CustomBlockChoice, CustomBlockProblem } from './CustomBlockFields.tsx'

/** The colour a block type is drawn in: the core colours as tiles, each with its swatch, its name and a mark when chosen. */
export function CustomBlockColourPicker({
  id,
  value,
  problem,
  onChange,
}: {
  /** The id of the group; the group's problem stands under the same id. */
  id: string
  value: string
  /** What is still wrong with the choice after a save was tried. */
  problem?: string
  onChange: (colour: string) => void
}) {
  // A colour the file gave that is not a core colour stays offered, so saving keeps it as it is.
  const offered = BLOCK_COLOURS.some((one) => one.value === value) ? BLOCK_COLOURS : [{ value, label: 'From the file' }, ...BLOCK_COLOURS]
  return (
    <fieldset className="field custom-block-choice-group" id={id}>
      <legend className="field__label">Colour</legend>
      <div className="custom-block-choice__options custom-block-colours">
        {offered.map((colour, at) => (
          <CustomBlockChoice key={colour.value} id={`${id}-${at}`} group={id} value={colour.value} checked={colour.value === value} name={colour.label} onChange={onChange}>
            <span className="custom-block-colours__swatch" style={{ background: colour.value } as CSSProperties} aria-hidden="true" />
          </CustomBlockChoice>
        ))}
      </div>
      {problem !== undefined && (
        <CustomBlockProblem id={`${id}-problem`}>{problem}</CustomBlockProblem>
      )}
    </fieldset>
  )
}
