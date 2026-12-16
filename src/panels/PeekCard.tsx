import { useEffect, useMemo, useRef } from 'react'
import { LEVEL_LABEL } from '../model/levels.ts'
import { beneathOf, pictureOf } from '../state/peek.ts'
import { useDiagramsKept } from '../state/diagrams.ts'
import { openFromMarker } from '../state/playback.ts'

/**
 * The peek card (spec 19, N.2b): what lies beneath a marker, without leaving the diagram. It
 * appears after the pointer rests on the marker for 400 ms, when Space is pressed with the block
 * selected, or when a touch holds the marker for a moment. Clicking the picture goes in; moving
 * away or Esc closes it.
 */
export function PeekCard({ opensId, onClose }: { opensId: string; onClose: () => void }) {
  const kept = useDiagramsKept()
  const card = useRef<HTMLDivElement>(null)
  const picture = useMemo(() => {
    const target = kept.find((diagram) => diagram.id === opensId)
    return target ? pictureOf(target.model) : ''
  }, [kept, opensId])

  // Focus once when the card opens. A parent that gives a new `onClose` on every render must not
  // take the keyboard again.
  useEffect(() => {
    card.current?.focus()
  }, [opensId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const beneath = beneathOf(kept, opensId)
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
          // The picture goes in, the same as the marker under it.
          openFromMarker(opensId)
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
        {beneath.owner !== '' && <p className="peek-card__owner">{beneath.owner}</p>}
      </div>
    </div>
  )
}
