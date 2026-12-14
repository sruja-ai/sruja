import { NodeResizer } from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { NOTE_LEAST, NOTE_PADDING, NOTE_SIZE, NOTE_TEXT } from '../../model/notes.ts'
import { paletteEntry } from '../../packs/resolve.ts'
import { useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import type { NoteFlowNode } from '../toFlow.ts'
import { useHeightFollow } from './useHeightFollow.ts'

/**
 * One note on the canvas: words on a card in the colour of its type, beside the blocks they are
 * about. It has no icon and no dot, since nothing joins to it. It is as tall as its words at the
 * width it is given, and never cuts them short.
 */
export function NoteNode({ id, selected }: NodeProps<NoteFlowNode>) {
  const node = useDiagram((state) => state.model.nodes.find((candidate) => candidate.id === id))
  const packs = useDiagram((state) => state.packs)
  const width = useDiagram((state) => state.model.layout[id]?.w ?? NOTE_SIZE.w)
  const height = useDiagram((state) => state.model.layout[id]?.h)
  // Writing is asked for from anywhere: a double-click here, or Enter with the note selected.
  const renaming = useUi((state) => state.renaming === id)
  const viewOnly = useUi((state) => state.viewOnly)

  // The browser wraps a note's words, as it wraps them in the box they are written in, so that they break the same way before
  // and after writing. The note is made as tall as it measures them to be.
  const written = useMemo(() => ({ text: node?.name, width }), [node, width])
  const roomy = useMemo(() => (measured: number) => Math.max(NOTE_SIZE.h, 2 * NOTE_PADDING.y + measured), [])
  const words = useHeightFollow<HTMLDivElement>(id, written, roomy, height, renaming)

  if (!node) return null

  return (
    <div className="note" style={{ '--block': paletteEntry(packs, node.type)?.colour ?? 'var(--ink-400)' } as CSSProperties}>
      <NodeResizer
        isVisible={selected && !node.locked && !viewOnly}
        minWidth={NOTE_LEAST.w}
        minHeight={NOTE_LEAST.h}
        lineClassName="block__resize-line"
        handleClassName="block__resize-handle"
        onResizeStart={() => useDiagram.getState().beginGesture()}
        onResizeEnd={(_event, params) => {
          useDiagram.getState().gestureResize(id, { w: params.width, h: params.height })
          useDiagram.getState().endGesture()
        }}
      />
      <div ref={words}>
        {renaming ? (
          <NoteEditor id={id} text={node.name} />
        ) : (
          <span className="note__lines" onDoubleClick={() => !viewOnly && useUi.getState().setRenaming(id)}>
            {node.name === '' ? (
              // A note with nothing in it yet says how to write in it.
              <span className="note__line note__placeholder">Write here…</span>
            ) : (
              // Each line written in the note, as Enter made it; a long one wraps where the browser wraps it.
              node.name.split('\n').map((written, at) => (
                <span key={at} className="note__line">
                  {written}
                </span>
              ))
            )}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * The box a note is written in. Enter starts a new line, as in any text; Ctrl/Cmd+Enter, or a
 * click anywhere else, keeps what was written; Escape puts back what was there. The box grows
 * with its words, and what is written goes into the diagram once, at the end, as one undo step.
 */
function NoteEditor({ id, text }: { id: string; text: string }) {
  const [draft, setDraft] = useState(text)
  const discarded = useRef(false)
  const element = useRef<HTMLTextAreaElement>(null)
  // The box is kept by the element, to be measured, and opens with the focus and the caret at the end, so that writing goes on
  // from what is there. This is made once, so that it runs when the box appears and not after every letter, which would pull
  // the caret to the end each time.
  const attach = useCallback((box: HTMLTextAreaElement | null) => {
    element.current = box
    if (!box) return
    box.focus()
    box.setSelectionRange(box.value.length, box.value.length)
  }, [])

  // The box is as tall as its words, so that no scrollbar comes up inside it while writing. It is measured rather than
  // worked out, so that the note is as tall after writing as it was while the words were being written. A last line
  // that is still empty, the one the cursor is on after Enter, may not be counted by the measurement, so every line
  // written in the note is counted too.
  useLayoutEffect(() => {
    const box = element.current
    if (!box) return
    box.style.height = '0'
    box.style.height = `${Math.max(box.scrollHeight, draft.split('\n').length * NOTE_TEXT.line)}px`
  }, [draft])

  const close = () => {
    if (!discarded.current && draft !== text) useDiagram.getState().updateBlock(id, { name: draft })
    useUi.getState().setRenaming(null)
  }

  return (
    <textarea
      id={`note-${id}`}
      className="note__editor nodrag nopan nowheel"
      ref={attach}
      value={draft}
      aria-label="Note"
      placeholder="Write here…"
      rows={1}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={close}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') {
          discarded.current = true
          event.currentTarget.blur()
        } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  )
}
