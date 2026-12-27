import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { LEVEL_LABEL } from '../model/levels.ts'
import { isStandIn } from '../model/standIn.ts'
import { beneathOf, levelsAbove, pictureOf } from '../state/peek.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { openFromMarker } from '../state/playback.ts'
import { showMarks } from '../state/reviewMarks.ts'
import { useUi } from '../state/ui.ts'

/**
 * The peek card (spec 19, N.2b): what lies beneath a marker, without leaving the diagram. It
 * appears after the pointer rests on the marker for 400 ms, when Space is pressed with the block
 * selected, or when a touch holds the marker for a moment. Clicking the picture goes in; moving
 * away or Esc closes it.
 *
 * Beside the inside, the block may carry named views (roadmap #199): the card is then the menu, the
 * inside first and the views after it, each opening by the block the way the marker does.
 */
export function PeekCard({ blockId, blockName, insideId, views, onClose }: { blockId: string; blockName: string; insideId?: string; views: readonly { label: string; diagram: string }[]; onClose: () => void }) {
  const kept = useDiagramsKept()
  // The block the card is drawn for, and the way in to the open diagram, read for a stand-in: it stands for a block
  // drawn in full in a diagram above, which the trail of the way in counts.
  const block = useDiagram((state) => state.model.nodes.find((one) => one.id === blockId))
  const trail = useDiagrams((state) => state.trail)
  const card = useRef<HTMLDivElement>(null)
  const picture = useMemo(() => {
    if (insideId === undefined) return ''
    const target = kept.find((diagram) => diagram.id === insideId)
    return target ? pictureOf(target.model) : ''
  }, [kept, insideId])

  useLayoutEffect(() => {
    const menu = card.current
    const wrap = menu?.parentElement
    const marker = wrap?.querySelector<HTMLButtonElement>('.opens-marker')
    const canvas = wrap?.closest('.canvas')
    const viewport = wrap?.closest('.react-flow__viewport')
    if (!menu || !wrap || !marker || !canvas || !viewport) return

    // The top layer clears the zoom controls and keeps the preview in screen
    // pixels while it remains a child of the marker for pointer events.
    menu.showPopover()
    const place = () => {
      const bounds = canvas.getBoundingClientRect()
      const anchor = marker.getBoundingClientRect()
      const top = Math.min(anchor.top, bounds.bottom - 4)
      const bottom = Math.max(anchor.bottom, bounds.top + 4)
      const above = top - bounds.top
      const below = bounds.bottom - bottom
      const flip = above > below
      const width = Math.min(200, bounds.width - 8)
      const left = Math.max(bounds.left + 4, Math.min(anchor.left + (anchor.width - width) / 2, bounds.right - width - 4))
      menu.style.width = width + 'px'
      menu.style.maxHeight = Math.max(above, below) - 4 + 'px'
      menu.style.left = left + 'px'
      menu.style.top = (flip ? top : bottom) + 'px'
      menu.style.transform = flip ? 'translateY(-100%)' : 'none'
    }
    place()
    menu.focus({ preventScroll: true })
    const resize = new ResizeObserver(place)
    resize.observe(canvas)
    resize.observe(wrap)
    const movement = new MutationObserver(place)
    const options = { attributes: true, attributeFilter: ['style'] }
    movement.observe(viewport, options)
    const node = wrap.closest('.react-flow__node')
    if (node) movement.observe(node, options)
    return () => {
      menu.hidePopover()
      resize.disconnect()
      movement.disconnect()
    }
  }, [insideId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        card.current?.parentElement?.querySelector<HTMLButtonElement>('.opens-marker')?.focus({ preventScroll: true })
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // A talk and a recording go into the inside, whatever view was asked for, so the view buttons
  // would promise a way in they do not take. They stand disabled while one is running (roadmap #199).
  const marked = useUi(showMarks)
  const restricted = useUi((state) => Boolean(state.presenting) || Boolean(state.recording))
  // Only views whose diagram is kept here are offered: one that is not kept would open nothing.
  const offered = views.filter((view) => kept.some((diagram) => diagram.id === view.diagram))
  const beneath = insideId === undefined ? null : beneathOf(kept, insideId)
  // A stand-in stands for a block drawn in full in a diagram above: its card says how far up that is, and nothing of
  // what lies beneath that diagram, which is the original's business and not the stand-in's.
  const standIn = isStandIn(block ?? { standIn: undefined })
  const above = standIn && insideId !== undefined ? levelsAbove(trail, insideId) : 0
  // Nothing kept to show: the views were filtered by the marker, so this cannot happen.
  if (!beneath && offered.length === 0) return null

  const go = (viewId?: string) => {
    onClose()
    openFromMarker(blockId, viewId)
  }

  return (
    <div popover="manual" className="peek-card nodrag nopan nowheel" role="dialog" aria-label={beneath ? (standIn ? `Where "${blockName}" is drawn in full, "${beneath.name}"` : `What is in "${beneath.name}"`) : `The named views of "${blockName}"`} tabIndex={-1} ref={card}>
      {/* The picture is drawn from the saved model, so it matches the diagram without a screenshot.
          It goes in by the block, the same road the marker under it takes. */}
      {beneath && (
        <button
          type="button"
          className="peek-card__picture"
          aria-label={`Open "${beneath.name}"`}
          onClick={() => go()}
          dangerouslySetInnerHTML={{ __html: picture }}
        />
      )}
      {beneath && (
        <div className="peek-card__facts">
          <p className="peek-card__name">{beneath.name}</p>
          {beneath.level !== undefined && <p className="peek-card__level">{LEVEL_LABEL[beneath.level as keyof typeof LEVEL_LABEL]}</p>}
          <p className="peek-card__meta">
            {beneath.blocks} {beneath.blocks === 1 ? 'block' : 'blocks'}
            {standIn
              ? (above > 0 ? ` · ${above} ${above === 1 ? 'level' : 'levels'} above` : '')
              : `${beneath.levels > 0 ? ` · ${beneath.levels} ${beneath.levels === 1 ? 'level' : 'levels'} beneath` : ''}${marked && beneath.questions > 0 ? ` · ${beneath.questions} open ${beneath.questions === 1 ? 'question' : 'questions'}` : ''}`}
          </p>
          {beneath.owner !== '' && <p className="peek-card__owner">{beneath.owner}</p>}
        </div>
      )}
      {offered.length > 0 && (
        <ul className="peek-card__views">
          {offered.map((view) => {
            const named = kept.find((diagram) => diagram.id === view.diagram)
            return (
              <li key={view.diagram}>
                <button type="button" className="peek-card__go" disabled={restricted} title={restricted ? 'During a talk or a recording the marker goes into the inside; named views are for reading.' : undefined} onClick={() => go(view.diagram)}>
                  {view.label}
                  {named && <span className="peek-card__view-name">{named.name}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
