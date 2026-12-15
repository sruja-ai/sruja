import { useEffect, useRef, useState } from 'react'
import { LEVEL_LABEL } from '../model/levels.ts'
import { beneathOf, pictureOf } from '../state/peek.ts'
import { diagramsKept } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'

/**
 * The peek card (spec 19, N.2b): what lies beneath a marker, without leaving the diagram. It
 * appears after the pointer rests on the marker for 400 ms, or when Space is pressed with the block
 * selected. Clicking the picture goes in; moving away or Esc closes it.
 */
export function PeekCard({ opensId, onClose }: { opensId: string; onClose: () => void }) {
  const [picture, setPicture] = useState('')
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const diagrams = diagramsKept()
    const beneath = beneathOf(diagrams, opensId)
    if (!beneath) return
    const target = diagrams.find((diagram) => diagram.id === opensId)
    if (target) setPicture(pictureOf(target.model))
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    card.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [opensId, onClose])

  const beneath = beneathOf(diagramsKept(), opensId)
  if (!beneath) return null

  return (
    <div className="peek-card" role="dialog" aria-label={`What is in "${beneath.name}"`} tabIndex={-1} ref={card}>
      {/* The picture is drawn from the saved model, so it matches the diagram without a screenshot. */}
      <button
        type="button"
        className="peek-card__picture"
        aria-label={`Open "${beneath.name}"`}
        onClick={() => {
          onClose()
          void useUi.getState().select({ nodes: [] })
          // Opening is left to the caller's marker click; the picture is the same target.
          document.dispatchEvent(new CustomEvent('sruja:peek-open', { detail: opensId }))
        }}
        dangerouslySetInnerHTML={{ __html: picture }}
      />
      <div className="peek-card__facts">
        <p className="peek-card__name">{beneath.name}</p>
        {beneath.level !== undefined && <p className="peek-card__level">{LEVEL_LABEL[beneath.level as keyof typeof LEVEL_LABEL]}</p>}
        <p className="peek-card__meta">
          {beneath.blocks} {beneath.blocks === 1 ? 'block' : 'blocks'}
          {beneath.levels > 0 ? ` · ${beneath.levels} ${beneath.levels === 1 ? 'level' : 'levels'} beneath` : ''}
          {beneath.questions > 0 ? ` · ${beneath.questions} open ${beneath.questions === 1 ? 'question' : 'questions'}` : ''}
        </p>
      </div>
    </div>
  )
}

/** How long the pointer must rest on a marker before the peek appears. */
export const PEEK_DELAY = 400

/** Listens for the peek card asking to open a diagram. */
export function usePeekOpen(onOpen: (id: string) => void): void {
  useEffect(() => {
    const listen = (event: Event) => onOpen((event as CustomEvent<string>).detail)
    document.addEventListener('sruja:peek-open', listen)
    return () => document.removeEventListener('sruja:peek-open', listen)
  }, [onOpen])
}
