import { GripVertical, Layers, Search } from 'lucide-react'
import type { CSSProperties, DragEvent } from 'react'
import { useT } from '../i18n/useT.ts'
import { iconOf, type Offered } from '../packs/resolve.ts'
import type { PaletteEntry, Starter } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { BlockIcon } from '../canvas/icons.tsx'
import { ShapeGlyph } from '../canvas/ShapeGlyph.tsx'
import { shapeOf } from '../model/blockShapes.ts'
import type { Model } from '../model/types.ts'

/** One block type: its icon, its name, and what it is for on hover. Drag it onto the canvas, or click to add. */
export function PaletteItem({
  entry,
  model,
  onAdd,
  detail,
  tip,
  aria,
  draggable,
  onDragStart,
  onDragEnd,
}: {
  entry: PaletteEntry
  model: Model
  onAdd: (type: string) => void
  detail?: string
  tip?: string
  aria?: string
  draggable: boolean
  onDragStart: (event: DragEvent, type: string) => void
  onDragEnd: (event: DragEvent, type: string) => void
}) {
  const t = useT()
  const packs = useDiagram((state) => state.packs)
  const shape = shapeOf(model, entry.type)
  const hover = tip ?? (entry.description ? `${entry.label}: ${entry.description}` : t('palette.addGeneric', { name: entry.label.toLowerCase() }))
  return (
    <li
      className="palette__item"
      draggable={draggable}
      onDragStart={(event: DragEvent) => onDragStart(event, entry.type)}
      onDragEnd={(event: DragEvent) => onDragEnd(event, entry.type)}
    >
      <button type="button" className="palette__button" onClick={() => onAdd(entry.type)} title={hover} aria-label={aria ?? t('palette.addNamed', { name: entry.label })}>
        <span className="palette__icon" style={{ '--block': entry.colour } as CSSProperties}>
          {shape !== 'card' && <ShapeGlyph shape={shape} />}
          {entry.type === 'searchIndex' ? <Search size={16} aria-hidden="true" /> : <BlockIcon icon={iconOf(packs, entry.type)} size={16} />}
        </span>
        <span className="palette__text">
          <span className="palette__label">{entry.label}</span>
          {detail && <span className="palette__detail">{detail}</span>}
        </span>
      </button>
      <GripVertical className="palette__grip" size={14} aria-hidden="true" />
    </li>
  )
}

/** A piece of a diagram to drop in whole. Click to add it at the current target position. */
export function StarterItem({ starter, onAdd }: { starter: Offered<Starter>; onAdd: (starter: Offered<Starter>) => void }) {
  const t = useT()
  return (
    <li className="palette__item">
      <button
        type="button"
        className="palette__button"
        onClick={() => onAdd(starter)}
        title={`${starter.name}: ${starter.description ?? ''}`}
        aria-label={t('palette.addNamed', { name: starter.name })}
      >
        <span className="palette__icon palette__icon--piece">
          <Layers size={16} aria-hidden="true" />
        </span>
        <span className="palette__text">
          <span className="palette__label">{starter.name}</span>
          <span className="palette__detail">{t('palette.starterBlocks', { count: starter.diagram.nodes.length })}</span>
        </span>
      </button>
    </li>
  )
}
