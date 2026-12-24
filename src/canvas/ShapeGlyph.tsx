import type { BlockShape } from '../model/blockShapes.ts'
import { outlineOf } from '../model/blockOutline.ts'

/** A small drawing of a block shape, for the palette, the key and the shape picker. */
export function ShapeGlyph({ shape }: { shape: BlockShape }) {
  const { path, detail } = outlineOf(shape, 44, 28)
  return (
    <svg className="shape-glyph" viewBox="-1 -1 46 30" aria-hidden="true">
      <path d={path} />
      {detail && <path d={detail} />}
    </svg>
  )
}
