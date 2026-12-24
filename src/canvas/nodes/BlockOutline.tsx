import { outlineOf } from '../../model/blockOutline.ts'
import type { BlockShape } from '../../model/blockShapes.ts'

export function BlockOutline({ shape, w, h }: { shape: BlockShape; w: number; h: number }) {
  const { path, detail } = outlineOf(shape, w, h)
  return (
    <svg className="block-outline" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="block-outline__ring" d={path} />
      <path className="block-outline__edge" d={path} />
      {detail && <path className="block-outline__detail" d={detail} />}
    </svg>
  )
}
