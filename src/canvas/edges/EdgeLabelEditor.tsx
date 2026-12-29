import { EdgeLabelRenderer, useViewportStore } from '@xyflow/react'
import { useRef, useState } from 'react'
import type { Point } from '../../model/ops.ts'
import type { Rect } from '../../model/groups.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { finishEditing, focusStays } from '../focusedItem.ts'

const takeFocus = (input: HTMLInputElement | null) => {
  input?.focus()
  input?.select()
}

type EdgeLabelEditorProps = {
  id: string
  explicitLabel: string
  placeholder: string
  labelRect: Rect | null
  points: readonly Point[]
}

/**
 * Inline label input shown on double-click of a connection or its words.
 * Blank restores the automatically derived label; Escape discards the draft.
 */
export function EdgeLabelEditor({ id, explicitLabel, placeholder, labelRect, points }: EdgeLabelEditorProps) {
  const [draft, setDraft] = useState(explicitLabel)
  const discarded = useRef(false)
  const zoom = useViewportStore((state) => state.transform[2])
  const editorScale = Math.max(1, 1 / Math.max(zoom, 0.45))

  const mid =
    points.length >= 2
      ? { x: (points[0]!.x + points[points.length - 1]!.x) / 2, y: (points[0]!.y + points[points.length - 1]!.y) / 2 }
      : { x: 0, y: 0 }
  const x = labelRect ? labelRect.x + labelRect.w / 2 : mid.x
  const y = labelRect ? labelRect.y + labelRect.h / 2 : mid.y

  const save = () => {
    const next = draft.trim()
    if (!discarded.current && next !== explicitLabel.trim()) {
      useDiagram.getState().updateEdge(id, { label: next === '' ? null : next })
    }
  }
  const close = () => {
    save()
    useUi.getState().setRenamingEdge(null)
  }

  return (
    <EdgeLabelRenderer>
      <div
        className="link__label-editor nodrag nopan"
        style={{
          position: 'absolute',
          transform: `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${editorScale})`,
          pointerEvents: 'all',
        }}
      >
        <input
          id={`rename-edge-${id}`}
          className="link__label-input"
          value={draft}
          placeholder={placeholder || 'Add label'}
          ref={takeFocus}
          aria-label="Connection label"
          onChange={(event) => setDraft(event.target.value)}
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
      </div>
    </EdgeLabelRenderer>
  )
}
