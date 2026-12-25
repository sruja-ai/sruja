import { BLOCK_SHAPES, knownBlockShape } from '../model/blockShapes.ts'
import type { BlockShape } from '../model/blockShapes.ts'
import { ShapeGlyph } from '../canvas/ShapeGlyph.tsx'
import { CustomBlockChoice } from './CustomBlockFields.tsx'

const SHAPE_NAMES: Record<BlockShape, string> = { card: 'Card', cylinder: 'Cylinder', hexagon: 'Hexagon', pill: 'Pill', document: 'Document' }

/** Chooses the shape a custom type is drawn in. The first choice keeps the shape of the kind it extends. */
export function CustomBlockShapePicker({ id, value, inherited = 'card', onChange }: {
  id: string; value: unknown; inherited?: BlockShape; onChange: (shape: BlockShape | undefined) => void
}) {
  const unknown = value !== undefined && !knownBlockShape(value)
  return (
    <fieldset className="field custom-block-choice-group" id={id} aria-describedby={`${id}-hint`}>
      <legend className="field__label">Shape</legend>
      <div className="custom-block-choice__options custom-block-shapes">
        {BLOCK_SHAPES.map((shape) => {
          const shown = shape === 'card' ? inherited : shape
          const name = shown === shape ? SHAPE_NAMES[shape] : `Default (${SHAPE_NAMES[shown]})`
          return (
            <CustomBlockChoice key={shape} id={`${id}-${shape}`} group={id} value={shape} name={name}
              checked={(value === undefined ? 'card' : value) === shape}
              onChange={() => onChange(shape === 'card' ? undefined : shape)}>
              <ShapeGlyph shape={shown} />
            </CustomBlockChoice>
          )
        })}
      </div>
      <span className="field__hint" id={`${id}-hint`}>The block’s kind determines which review questions apply. Shape only changes its appearance.</span>
      {unknown && <span className="field__hint">Unknown shape. Drawn as a card.</span>}
    </fieldset>
  )
}
