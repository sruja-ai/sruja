import { X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { GROUP_KIND_LABEL } from '../model/groups.ts'
import { LINE_MEANING, legendLines, legendOf, OPENS_MEANING } from '../model/legend.ts'
import { IconButton } from '../panels/IconButton.tsx'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { ShapeGlyph } from './ShapeGlyph.tsx'
import { BlockIcon, OpensIcon } from './icons.tsx'

/**
 * The key to the diagram, on the canvas: what each colour stands for, what the kinds of line mean, which kinds of group
 * there are and what the mark on a corner means. It is worked out from what is in the diagram, as the key in an exported
 * picture is, so the two agree. Asked for from the status bar, it opens above that button and floats over the canvas, so
 * showing it moves no block and changes no zoom. A press outside it puts it away, and so does Escape, which gives the
 * focus back to that button; a visit starts with it closed. In a presentation it stays where it is put, at the foot.
 */

export function LegendPanel() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const legend = useMemo(() => legendOf(model, packs), [model, packs])
  const root = useRef<HTMLElement>(null)

  // The key arrives where the eyes are: on it, so Tab begins inside it and Escape closes it from there.
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [])

  // A sheet over the canvas: a press outside it, except on the button that owns it, puts it away, and Escape puts it
  // away and gives the focus back to that button. The listeners read the page in the capture phase, so they see the
  // page as the key was pressed, before the surface the keys belong to has answered it: while a presentation is on,
  // or a sheet, a menu, the quick-add box, a rename or a field holds the keys, they are that surface's to take — it
  // closes first, and the key stays for the next press. A press whose work is already done stands ahead of them too.
  useEffect(() => {
    const holdsTheKeys = (target: EventTarget | null) =>
      target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
    const onPointerDown = (event: PointerEvent) => {
      if (useUi.getState().presenting !== null) return
      if (!(event.target instanceof Node)) return
      if (root.current?.contains(event.target)) return
      if (event.target instanceof Element && event.target.closest('#legend-trigger')) return
      useUi.getState().setLegendShown(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || holdsTheKeys(event.target)) return
      // Another surface that manages its own Escape — a rename, a change of type — takes the key first. The key's
      // own sheet carries the same attribute, so the canvas's table stands aside for it; it is not one of the others.
      const owner = event.target instanceof Element ? event.target.closest('[data-handles-escape]') : null
      if (owner !== null && owner !== root.current) return
      const ui = useUi.getState()
      // The flags are the page's own ledger of what holds the keys, and the page's sheets, menus and dialogs are
      // read from the document, as the canvas's own keys read them: a name shown over the page that carries no
      // flag of its own, such as the More menu, stands ahead of the key all the same.
      const aSurfaceHolds =
        ui.presenting !== null || ui.morePage !== null || ui.renaming !== null || ui.quickAdd !== null || ui.exporting || ui.removing !== null || ui.deleting !== null || ui.detail !== null ||
        document.querySelector('.popover, [role="dialog"], [role="menu"]') !== null
      if (aSurfaceHolds) return
      event.preventDefault()
      ui.setLegendShown(false)
      document.getElementById('legend-trigger')?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  const lines = legendLines(legend)
  // The key stands mounted while it is asked for, even when the diagram gives it nothing to explain: the
  // Legend button names it in aria-controls, so the thing it names is always on the page while it is open.
  const explains = legend.blocks.length > 0 || lines.length > 0 || legend.groups.length > 0 || legend.opens

  // From its own close button, too, the focus goes back to the button that asked for it, as it does on Escape —
  // unless a talk is on, whose keys the button under the canvas does not hold: the talk keeps the keys it has.
  const closeLegend = () => {
    useUi.getState().setLegendShown(false)
    if (useUi.getState().presenting !== null) return
    document.getElementById('legend-trigger')?.focus()
  }

  return (
    <aside className="legend" id="legend" ref={root} tabIndex={-1} aria-labelledby="legend-caption" data-handles-escape hidden={!explains}>
      <header className="legend__header">
        <h2 className="legend__caption" id="legend-caption">Legend</h2>
        <IconButton label="Close the legend" onClick={closeLegend}>
          <X size={16} />
        </IconButton>
      </header>
      {legend.blocks.length > 0 && (
        <Part title="Blocks">
          {legend.blocks.map((block) => (
            <li key={JSON.stringify([block.type, block.shape])} className="legend__item">
              <span className="legend__sample legend__swatch" style={block.colour ? ({ '--sample': block.colour } as CSSProperties) : undefined}>
                {block.shape && <ShapeGlyph shape={block.shape} />}
                <BlockIcon icon={block.icon} size={14} />
              </span>
              {block.label}
            </li>
          ))}
        </Part>
      )}
      {lines.length > 0 && (
        <Part title="Lines">
          {lines.map((kind) => (
            <li key={kind} className="legend__item">
              <span className={`legend__sample legend__line legend__line--${kind}`} />
              {LINE_MEANING[kind]}
            </li>
          ))}
        </Part>
      )}
      {legend.groups.length > 0 && (
        <Part title="Groups">
          {legend.groups.map((kind) => (
            <li key={kind} className="legend__item">
              <span
                className={`legend__sample legend__frame${kind === 'zone' ? ' legend__frame--dotted' : kind === 'network' || kind === 'generic' ? ' legend__frame--dashed' : ''}`}
                style={{ '--sample': `var(--group-${kind})` } as CSSProperties}
              />
              {GROUP_KIND_LABEL[kind]}
            </li>
          ))}
        </Part>
      )}
      {legend.opens && (
        <Part title="Marks">
          <li className="legend__item">
            <span className="legend__sample legend__mark">
              <OpensIcon />
            </span>
            {OPENS_MEANING}
          </li>
        </Part>
      )}
    </aside>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="legend__part">
      <h2 className="legend__title">{title}</h2>
      <ul className="legend__list">{children}</ul>
    </section>
  )
}
