import { ArrowLeft, GripVertical, Layers, Search, X } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, KeyboardEvent } from 'react'
import { BlockIcon } from '../canvas/icons.tsx'
import { centreOfView, showAdded } from '../canvas/focus.ts'
import { ShapeGlyph } from '../canvas/ShapeGlyph.tsx'
import { shapeOf } from '../model/blockShapes.ts'
import { startSizeOf } from '../model/blockText.ts'
import { isGroup } from '../model/groups.ts'
import type { Point } from '../model/ops.ts'
import { defaultFrameSpot } from '../canvas/defaultFrameSpot.ts'
import { besideBlock, clearAt } from '../model/overlaps.ts'
import type { Model } from '../model/types.ts'
import { groupPalette, iconOf, paletteEntry, searchPalette, startersOf, suggestionsFor } from '../packs/resolve.ts'
import type { Offered } from '../packs/resolve.ts'
import type { PaletteEntry, Starter } from '../packs/types.ts'
import { useT } from '../i18n/useT.ts'
import { useDiagram } from '../state/store.ts'
import { dropIn } from '../state/starters.ts'
import { useUi } from '../state/ui.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { IconButton } from './IconButton.tsx'

export type PaletteProps = {
  /** Initial search query carried over when switching from QuickAdd compact search. */
  initialQuery?: string
  /** QuickAdd collects the name and type before committing the block. */
  onPickType?: (type: string, beside?: string) => void
  pickingType?: boolean
  /** Called when an item is inserted or dropped, or when the browse popover is dismissed. */
  onClose?: () => void
  /** Called when dismissing via Escape specifically (lets QuickAdd restore opener focus). */
  onDismiss?: () => void
  /** Called to switch back to QuickAdd compact search. */
  onBack?: () => void
  /** Called when dragging a block starts or ends so the host popover can fade for drop-through. */
  onDragStateChange?: (dragging: boolean) => void
  /** Preferred canvas position (in canvas units) for additions made from this browser. */
  placeAt?: Point
  preferFrame?: boolean
  /** Optional hook run before adding a block (e.g. leaving view-only mode from EmptyCanvas). */
  onBeforeAdd?: () => void
  /** Optional block to join additions to when opened from a connected QuickAdd request. */
  connectFrom?: string
}

/**
 * Full categorized block catalogue browser: starters, category groups, recently used blocks,
 * likely-next suggestions for the selected block, search, and packs shortcut. Rendered as a
 * popover inside QuickAdd (and usable standalone with no required props).
 */
export function Palette({
  initialQuery = '',
  onPickType,
  pickingType,
  onClose,
  onDismiss,
  onBack,
  onDragStateChange,
  onBeforeAdd,
  preferFrame,
  placeAt,
  connectFrom,
}: PaletteProps = {}) {
  const t = useT()
  const packs = useDiagram((state) => state.packs)
  const model = useDiagram((state) => state.model)
  const recent = useUi((state) => state.recent)
  const selected = useUi((state) => state.selected.nodes)
  const flow = useReactFlow()
  const list = useRef<HTMLElement>(null)
  const header = useRef<HTMLElement>(null)
  const [query, setQuery] = useState(initialQuery)
  const available = useMemo(() => (entry: PaletteEntry) => !connectFrom || (entry.type !== 'note' && !isGroup(entry)), [connectFrom])
  const groups = useMemo(() => groupPalette(packs, recent).map(([title, entries]) => [title, entries.filter(available)] as const)
    .filter(([, entries]) => entries.length), [packs, recent, available])
  const matches = useMemo(() => searchPalette(packs, query).filter(available), [packs, query, available])
  const starters = useMemo(() => startersOf(packs), [packs])
  // Keep block search scoped to the open diagram.
  const openId = useDiagrams((state) => state.id)
  const [queryFor, setQueryFor] = useState(openId)
  if (openId !== queryFor) {
    setQueryFor(openId)
    setQuery('')
  }

  // With one non-group block selected, list what usually comes after it after the categories.
  const next = useMemo(() => {
    const node = selected.length === 1 ? model.nodes.find((candidate) => candidate.id === selected[0]) : undefined
    if (!node || isGroup(node) || (connectFrom && connectFrom !== node.id)) return []
    const suggestions = suggestionsFor(packs, node.type).flatMap((suggestion) => {
      const entry = paletteEntry(packs, suggestion.type)
      return entry ? [{ entry, reasons: suggestion.reasons }] : []
    })
    return suggestions.map((suggestion) => ({ ...suggestion, joinedTo: node.name }))
  }, [model, selected, packs, connectFrom])

  const popover = onClose !== undefined || onDismiss !== undefined || onBack !== undefined
  useEffect(() => {
    if (!popover || typeof document === 'undefined') return
    const frame = requestAnimationFrame(() => document.getElementById('palette-search')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [popover])

  const packNames = packs.map((pack) => pack.name).join(', ')

  const add = (type: string) => {
    if (onPickType) return onPickType(type)
    const current = useDiagram.getState().model
    const size = startSizeOf(current, packs, type)
    const inside = preferFrame ? defaultFrameSpot(current, size, connectFrom) : undefined
    const at = inside ?? (connectFrom
      ? besideBlock(current, connectFrom, type, packs)
      : (() => {
          const middle = placeAt ?? centreOfView(flow)
          return clearAt(current, { x: middle.x - size.w / 2, y: middle.y - size.h / 2 }, size)
        })())
    if (!at) {
      onClose?.()
      return
    }
    onBeforeAdd?.()
    const id = useDiagram.getState().addBlock(type, at, connectFrom)
    showAdded(flow, id, inside !== undefined)
    useUi.getState().select({ nodes: [id] })
    useUi.getState().noteUsed(type)
    onClose?.()
  }

  // A block that usually comes after the selected one lands beside it and joined to it.
  const addBeside = (type: string) => {
    if (onPickType) return onPickType(type, selected[0])
    const current = useDiagram.getState().model
    const inside = preferFrame ? defaultFrameSpot(current, startSizeOf(current, packs, type), selected[0]) : undefined
    const at = inside ?? besideBlock(current, selected[0] ?? '', type, packs)
    if (!at) return add(type)
    onBeforeAdd?.()
    const id = useDiagram.getState().addBlock(type, at, selected[0])
    showAdded(flow, id, inside !== undefined)
    useUi.getState().select({ nodes: [id] })
    useUi.getState().noteUsed(type)
    onClose?.()
  }

  const addStarter = (starter: Offered<Starter>) => {
    onBeforeAdd?.()
    dropIn(starter, placeAt ?? centreOfView(flow))
    onClose?.()
  }

  const onDragStart = (event: DragEvent, type: string) => {
    if (connectFrom) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData('application/reactflow', type)
    event.dataTransfer.effectAllowed = 'move'
    useUi.getState().setDragging(type)
    onDragStateChange?.(true)
  }

  const onDragEnd = (event: DragEvent, type: string) => {
    onDragStateChange?.(false)
    useUi.getState().setDragging(null)
    if (event.dataTransfer?.dropEffect && event.dataTransfer.dropEffect !== 'none') {
      useUi.getState().noteUsed(type)
      onClose?.()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      const closeHandler = onDismiss ?? onClose
      closeHandler?.()
    }
  }

  const searching = query.trim() !== ''

  const showNext = () => {
    const aside = list.current
    const head = header.current
    const section = aside?.querySelector<HTMLElement>('[data-next-section]')
    if (!aside || !head || !section) return
    const under = head.getBoundingClientRect().bottom + (Number.parseFloat(getComputedStyle(head).marginBottom) || 0)
    aside.scrollTo({ top: aside.scrollTop + section.getBoundingClientRect().top - under, behavior: 'smooth' })
  }

  return (
    <aside
      ref={list}
      className={popover ? 'palette palette--popover' : 'palette'}
      aria-label={t('palette.blocks')}
      onKeyDown={onKeyDown}
    >
      <header ref={header} className="palette__header">
        <div className="palette__bar">
          {onBack && (
            <button type="button" className="palette__back" onClick={onBack} aria-label={t('palette.backToSearch')}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{t('palette.quickSearch')}</span>
            </button>
          )}
          <h2 className="panel-title">{t('palette.blocks')}</h2>
          {(onDismiss ?? onClose) && (
            <IconButton label={t('palette.close')} onClick={() => (onDismiss ?? onClose)?.()}>
              <X size={16} />
            </IconButton>
          )}
        </div>

        <Fragment key={openId}>
          <p className="panel-hint palette__hint">
            {next.length > 0 ? (
              <button type="button" className="link-button palette__cue" onClick={showNext}>
                {t('palette.nextCue')}
              </button>
            ) : (
              t('palette.dragHint')
            )}
          </p>
          <label className="palette__search">
            <Search size={14} aria-hidden="true" />
            <input
              id="palette-search"
              type="search"
              placeholder={t('palette.findBlock')}
              aria-label={t('palette.findBlock')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </Fragment>
      </header>

      <Fragment key={openId}>
        {searching ? (
          matches.length === 0 ? (
            <p className="palette__empty" role="status">
              {t('palette.noMatch', { query: query.trim() })}
            </p>
          ) : (
            <ul className="palette__items">
              {matches.map((entry) => (
                <PaletteItem
                  key={entry.type}
                  entry={entry}
                  model={model}
                  onAdd={add}
                  detail={entry.category}
                  draggable={!connectFrom}
                  onDragStart={onDragStart}
                  onDragEnd={onDragEnd}
                />
              ))}
            </ul>
          )
        ) : (
          <>
            {!connectFrom && !pickingType && starters.length > 0 && (
              <section className="palette__group" aria-label={t('palette.startFromPiece')}>
                <h3 className="palette__category">{t('palette.startFromPiece')}</h3>
                <ul className="palette__items">
                  {starters.map((starter) => (
                    <StarterItem key={`${starter.packId}:${starter.id}`} starter={starter} onAdd={addStarter} />
                  ))}
                </ul>
              </section>
            )}

            {groups.map(([category, entries]) => (
              <section key={category} className="palette__group">
                <h3 className="palette__category">{category}</h3>
                <ul className="palette__items">
                  {entries.map((entry) => (
                    <PaletteItem
                      key={`${category}:${entry.type}`}
                      entry={entry}
                      model={model}
                      onAdd={add}
                      draggable={!connectFrom}
                      onDragStart={onDragStart}
                      onDragEnd={onDragEnd}
                    />
                  ))}
                </ul>
              </section>
            ))}

            {next.length > 0 && (
              <section className="palette__group palette__group--next" aria-label={t('palette.likelyNext')} data-next-section>
                <h3 className="palette__category">{t('palette.likelyNext')}</h3>
                <ul className="palette__items">
                  {next.map(({ entry, reasons, joinedTo }) => (
                    <PaletteItem
                      key={`next:${entry.type}`}
                      entry={entry}
                      model={model}
                      onAdd={addBeside}
                      detail={reasons[0]}
                      tip={reasons.join(' ')}
                      aria={t('palette.nextNamed', { name: entry.label, joinedTo })}
                      draggable={!connectFrom}
                      onDragStart={onDragStart}
                      onDragEnd={onDragEnd}
                    />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </Fragment>

      <footer className="palette__packs">
        {t('palette.packs', { names: packNames })}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            const ui = useUi.getState()
            ui.select({ nodes: [], edges: [] })
            ui.setTab('properties')
            if (!ui.panelOpen) ui.togglePanel()
            onClose?.()
          }}
        >
          {t('palette.change')}
        </button>
      </footer>
    </aside>
  )
}

/** One block type: its icon, its name, and what it is for on hover. Drag it onto the canvas, or click to add. */
function PaletteItem({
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
function StarterItem({ starter, onAdd }: { starter: Offered<Starter>; onAdd: (starter: Offered<Starter>) => void }) {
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
