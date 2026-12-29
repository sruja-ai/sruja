import { QuickAddName } from './QuickAddName.tsx'
import { ArrowLeft, LayoutGrid, Search } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { useDiagrams } from '../state/diagrams.ts'
import { NOTE_TYPE } from '../model/notes.ts'
import { canJoin, rectOf } from '../model/groups.ts'
import type { AnchorSide, EdgeLayout } from '../model/types.ts'
import { positionToSide } from './manualRouting.ts'
import { port } from './routeHelpers.ts'
import { lazyPart } from '../panels/lazyPart.ts'
import { CANVAS_ADD_BUTTON_ID, canvasAddRequests } from './CanvasAdd.tsx'

import { BlockIcon } from './icons.tsx'
import { startSizeOf } from '../model/blockText.ts'
import { defaultFrameSpot } from './defaultFrameSpot.ts'
import { besideBlock, clearAt } from '../model/overlaps.ts'
import { iconOf, paletteEntry, searchPalette, suggestionsFor } from '../packs/resolve.ts'
import { usePopupHeight, useQuickAddPointer } from './useQuickAddPointer.ts'
import { centreOfView, showAdded } from './focus.ts'
import { useT } from '../i18n/useT.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { QuickAdd } from '../state/ui.ts'

const Palette = lazyPart(() => import('../panels/Palette.tsx').then(part => ({ default: part.Palette })))

function closeRequest(request: QuickAdd): void {
  // A palette drop may have already opened the name field in a new request.
  if (useUi.getState().quickAdd !== request) return
  if (typeof document !== 'undefined') document.querySelector<HTMLElement>('.app__canvas')?.focus()
  canvasAddRequests.delete(request)
  useUi.getState().setQuickAdd(null)
}

/** How wide the box is. Its height depends on the list, so that is measured. */
const BOX_WIDTH = 268
const BROWSE_WIDTH = 320

const PORT_GAP = 80

function spotFromPort(model: ReturnType<typeof useDiagram.getState>['model'], sourceId: string, side: AnchorSide, size: { w: number; h: number }) {
  const from = rectOf(model, sourceId)
  switch (side) {
    case 'top':
      return { x: from.x + (from.w - size.w) / 2, y: from.y - PORT_GAP - size.h }
    case 'bottom':
      return { x: from.x + (from.w - size.w) / 2, y: from.y + from.h + PORT_GAP }
    case 'left':
      return { x: from.x - PORT_GAP - size.w, y: from.y + (from.h - size.h) / 2 }
    case 'right':
      return { x: from.x + from.w + PORT_GAP, y: from.y + (from.h - size.h) / 2 }
  }
}

function layoutForPort(model: ReturnType<typeof useDiagram.getState>['model'], sourceId: string, targetBox: { x: number; y: number; w: number; h: number }, side?: AnchorSide): EdgeLayout | undefined {
  if (!side) return undefined
  const autoSide = positionToSide(port(rectOf(model, sourceId), targetBox).side)
  return side !== autoSide ? { from: { side, offset: 0.5 } } : undefined
}

/**
 * A name and an optional type, committed together. Slash opens the catalogue first, and the
 * connection dot also offers existing blocks. No block or line is saved while naming.
 */
export function QuickAdd() {
  const request = useUi((state) => state.quickAdd)
  // A new request is a new box, seeded with what was typed to open it.
  if (!request) return null
  return <QuickAddBox key={`${request.x},${request.y},${request.query},${request.connectFrom ?? ''},${request.droppedType ?? ''}`} request={request} />
}

function QuickAddBox({ request }: { request: QuickAdd }) {
  const t = useT()
  const packs = useDiagram((state) => state.packs)
  const model = useDiagram((state) => state.model)
  const viewOnly = useUi((state) => state.viewOnly)
  // The block the new one is joined to, when there is one.
  const [joinsId, setJoinsId] = useState(request.connectFrom)
  const joins = useDiagram((state) => (joinsId ? (state.model.nodes.find((node) => node.id === joinsId)?.name ?? null) : null))
  const root = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const flow = useReactFlow()
  const diagramId = useDiagrams(state => state.id)
  const openedFor = useRef(diagramId)
  const [naming, setNaming] = useState(!!request.sketch)
  const [returnToName, setReturnToName] = useState(false)
  const [draft, setDraft] = useState(request.sketch ? request.query : '')
  const [selectedKind, setKind] = useState(request.droppedType)
  const kind = selectedKind ?? 'unclassified'
  const [query, setQuery] = useState(request.sketch ? '' : request.query)
  const filter = naming ? draft : query
  // The blocks already on the drawing that this one may join, best name match first. A note is not offered, and the
  // block the box was opened from is not offered to itself.
  const existing = useMemo(() => {
    if (!joinsId || (naming && !filter.trim()) || (!naming && returnToName)) return []
    const wanted = filter.trim().toLowerCase()
    return model.nodes
      .filter((candidate) => candidate.id !== joinsId && canJoin(model, joinsId, candidate.id) && candidate.name.toLowerCase().includes(wanted))
      .toSorted((a, b) => (a.name.toLowerCase().startsWith(wanted) ? 0 : 1) - (b.name.toLowerCase().startsWith(wanted) ? 0 : 1) || a.name.localeCompare(b.name))
  }, [model, joinsId, filter, naming, returnToName])
  const [active, setActive] = useState<number | null>(null)
  const [height, setHeight] = useState(0)
  const [browsing, setBrowsing] = useState(false)
  // With nothing typed and a block to join to, what usually comes after that block comes first.
  const matches = useMemo(() => {
    if (naming) return []
    const entries = searchPalette(packs, query).filter(entry => !joinsId || (entry.type !== NOTE_TYPE && entry.type !== 'group'))
    const node = joinsId ? model.nodes.find((candidate) => candidate.id === joinsId) : undefined
    if (query.trim() !== '' || !node) return entries
    const rank = new Map(suggestionsFor(packs, node.type).map((suggestion, index) => [suggestion.type, index]))
    return entries.toSorted((a, b) => (rank.get(a.type) ?? entries.length) - (rank.get(b.type) ?? entries.length))
  }, [packs, query, joinsId, model, naming])
  // One hand walks both sections: the blocks on the drawing, then the palette. The dot's box opens on
  // the drawing's own blocks, since joining one of them is what it asked about; every other opening
  // keeps the palette first, so Enter chooses a type.
  const whole = existing.length + matches.length
  const safeActive = whole === 0 ? 0 : Math.min(active ?? (request.askExisting || !matches.length ? 0 : existing.length), whole - 1)
  const activeOptionId = whole > 0 ? (safeActive < existing.length ? `quick-add-existing-${safeActive}` : `quick-add-option-${safeActive - existing.length}`) : undefined

  // The box is as tall as its list, so it is measured again whenever the list, mode, or note changes,
  // before anything is painted.
  useLayoutEffect(() => setHeight(root.current?.offsetHeight ?? 0), [matches, existing, joins, browsing, naming, kind])

  usePopupHeight(root, naming ? 'name' : browsing ? 'browse' : null, setHeight)

  useEffect(() => {
    if (!activeOptionId) return
    listRef.current?.querySelector<HTMLElement>(`#${activeOptionId}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeOptionId, matches.length, existing.length])

  const close = () => closeRequest(request)

  // A click anywhere else puts the box away.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || root.current?.contains(event.target)) return
      if (canvasAddRequests.has(request) && event.target instanceof Element && event.target.closest(`#${CANVAS_ADD_BUTTON_ID}`)) return
      closeRequest(request)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [request])

  useEffect(() => {
    if ((viewOnly && !request.fromEmptyCanvas) || diagramId !== openedFor.current || (joinsId && joins === null)) closeRequest(request)
  }, [viewOnly, request, diagramId, joinsId, joins])

  const place = (type: string, name: string) => {
    const diagram = useDiagram.getState()
    const ui = useUi.getState()
    if (ui.quickAdd !== request || (ui.viewOnly && !request.fromEmptyCanvas) || useDiagrams.getState().id !== openedFor.current) return
    if (ui.presenting || ui.recording || ui.comparisonShown || !paletteEntry(diagram.packs, type)) return close()
    if (joinsId && !diagram.model.nodes.some(node => node.id === joinsId)) return close()
    const size = startSizeOf(diagram.model, packs, type, name)
    // Centred where it was asked for, at the first clear place near it, or beside the block it joins.
    const inside = request.preferFrame ? defaultFrameSpot(diagram.model, size, joinsId) : undefined
    const centre = request.placeAt && { x: request.placeAt.x - size.w / 2, y: request.placeAt.y - size.h / 2 }
    const at = inside ?? (request.droppedType ? centre
      : centre && joinsId === request.connectFrom ? clearAt(diagram.model, centre, size)
      : joinsId && request.connectFromSide && request.connectFromSide !== 'right' && joinsId === request.connectFrom
        ? clearAt(diagram.model, spotFromPort(diagram.model, joinsId, request.connectFromSide, size), size)
      : joinsId ? besideBlock(diagram.model, joinsId, type, packs, name)
      : undefined)
    if (!at) return close()

    // Opening the empty canvas picker is reversible. Only a selection opts into editing.
    if (request.fromEmptyCanvas && ui.viewOnly) ui.toggleViewOnly()
    // Preserve the release point when the first explicit placement opens Properties.
    const firstDrop = !diagram.model.nodes.length && (request.droppedType || (request.placeAt && !request.preferFrame && !request.fromEmptyCanvas))
    if (firstDrop) ui.setViewFollows(false)
    const connectLayout = joinsId && joinsId === request.connectFrom
      ? layoutForPort(diagram.model, joinsId, { x: at.x, y: at.y, w: size.w, h: size.h }, request.connectFromSide)
      : undefined
    const id = diagram.addBlock(type, at, joinsId, name, connectLayout)
    // Beside a block near the edge of the view, or under what it had to clear, it can land out of sight: the view moves to show it.
    if (firstDrop) {
      const drawing = useDiagram.getState().model
      requestAnimationFrame(() => {
        if (useDiagram.getState().model === drawing) showAdded(flow, id)
      })
    } else if (!request.droppedType) showAdded(flow, id, inside !== undefined)
    useUi.getState().select({ nodes: [id] })
    useUi.getState().noteUsed(type)
    close()
  }

  const choose = (type: string, beside?: string) => {
    if (beside) setJoinsId(beside)
    if (type === NOTE_TYPE) return place(type, draft.trim())
    setKind(type)
    setBrowsing(false)
    setNaming(true)
  }

  const { dragging, carryName, onDragStart, onDragEnd, onListMouseDown, onOptionPointerMove, onPaletteDragState } =
    useQuickAddPointer(joinsId, draft, setActive, close)

  const dismiss = () => {
    const fromCanvasAdd = canvasAddRequests.has(request)
    close()
    if (fromCanvasAdd) document.getElementById(CANVAS_ADD_BUTTON_ID)?.focus()
    // The empty canvas remounts once the picker closes.
    else if (request.fromEmptyCanvas) requestAnimationFrame(() => document.getElementById('empty-add-block')?.focus())
  }

  // The block the box was opened from is joined to the one chosen. Nothing is said when the two are
  // joined already: the store has said so, and the box stays for another choice.
  const joinExisting = (blockId: string) => {
    if (!joinsId) return
    const ui = useUi.getState()
    if (ui.quickAdd !== request || ui.viewOnly || ui.presenting || ui.recording || ui.comparisonShown || useDiagrams.getState().id !== openedFor.current) return
    const model = useDiagram.getState().model
    const connectLayout = joinsId === request.connectFrom && model.nodes.some((n) => n.id === blockId)
      ? layoutForPort(model, joinsId, rectOf(model, blockId), request.connectFromSide)
      : undefined
    const id = useDiagram.getState().addConnection(joinsId, blockId, connectLayout)
    if (id === undefined) return
    useUi.getState().setFlashEdge(id)
    close()
  }

  const nameNewBlock = () => {
    setDraft(query)
    setKind(undefined)
    setNaming(true)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent?.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(Math.min(safeActive + 1, Math.max(whole - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(Math.max(safeActive - 1, 0))
    } else if (event.key === 'Home' && query === '' && whole > 0) {
      event.preventDefault()
      setActive(0)
    } else if (event.key === 'End' && query === '' && whole > 0) {
      event.preventDefault()
      setActive(whole - 1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (safeActive < existing.length) {
        const block = existing[safeActive]
        if (block) joinExisting(block.id)
      } else {
        const entry = matches[safeActive - existing.length]
        if (entry) choose(entry.type)
        else if (request.askExisting && !returnToName && query.trim()) nameNewBlock()
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation?.()
      if (returnToName) setNaming(true)
      else dismiss()
    }
  }

  const maxW = typeof window === 'undefined' ? 1024 : window.innerWidth
  const maxH = typeof window === 'undefined' ? 768 : window.innerHeight
  const boxWidth = browsing ? Math.min(BROWSE_WIDTH, Math.max(200, maxW - 16)) : BOX_WIDTH
  const x = request.fromEmptyCanvas ? request.x - boxWidth / 2 : request.x
  const y = request.fromEmptyCanvas ? request.y - height / 2 : request.y
  const left = Math.max(8, Math.min(x, maxW - boxWidth - 8))
  const top = Math.max(8, Math.min(y, maxH - height - 8))

  if (naming) {
    const label = kind === 'unclassified' ? t('quickAdd.chooseType') : paletteEntry(packs, kind)?.label ?? kind
    return (
      <QuickAddName root={root} position={{ left, top }} label={label} draft={draft} joins={joins}
        acceptType={selectedKind ? undefined : setKind}
        existing={existing} setDraft={setDraft} place={name => place(kind, name)} joinExisting={joinExisting}
        dismiss={dismiss} pickType={() => {
          setQuery('')
          setActive(null)
          setReturnToName(true)
          setNaming(false)
        }} />
    )
  }

  if (browsing) {
    const back = () => {
      setBrowsing(false)
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => document.getElementById('quick-add-search')?.focus())
    }
    const backButton = <button type="button" className="button" autoFocus onClick={back}>{t('palette.backToSearch')}</button>
    return (
      <div
        id="quick-add-dialog"
        onDragStart={carryName}
        className={dragging ? 'quick-add quick-add--browse is-dragging' : 'quick-add quick-add--browse'}
        style={{ left, top, width: boxWidth }}
        ref={root}
        role="dialog"
        aria-label={t('quickAdd.browseAria')}
      >
        <Suspense fallback={backButton}>
          <Palette
            initialQuery={query}
            onPickType={choose}
            pickingType={returnToName}
            placeAt={request.placeAt ?? centreOfView(flow)}
            connectFrom={joinsId}
            onDragStateChange={onPaletteDragState}
            onBeforeAdd={() => {
              const ui = useUi.getState()
              if (request.fromEmptyCanvas && ui.viewOnly) ui.toggleViewOnly()
            }}
            onBack={back}
            renderUnavailable={notice => <>{notice}{backButton}</>}
            onClose={close}
            onDismiss={() => {
              if (returnToName) {
                setBrowsing(false)
                setNaming(true)
              } else dismiss()
            }}
          />
        </Suspense>
      </div>
    )
  }

  return (
    <div id="quick-add-dialog" onDragStart={carryName} className={dragging ? 'quick-add is-dragging' : 'quick-add'} style={{ left, top }} ref={root} role="dialog" aria-label={t('quickAdd.addBlock')}>
      {returnToName && <button type="button" className="palette__back" onClick={() => setNaming(true)}>
        <ArrowLeft size={14} aria-hidden="true" />{t('quickAdd.backName')}
      </button>}
      <label className="quick-add__field">
        <Search size={16} aria-hidden="true" />
        <input
          id="quick-add-search"
          autoFocus
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={whole > 0}
          aria-controls="quick-add-list"
          aria-activedescendant={activeOptionId}
          value={query}
          placeholder={t('quickAdd.addBlock')}
          aria-label={t('quickAdd.searchLabel')}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(null)
          }}
          onKeyDown={onKeyDown}
        />
      </label>

      {joins && (
        <p className="quick-add__note">
          {t('quickAdd.joinedFrom')} <strong>{joins}</strong>
        </p>
      )}

      {request.askExisting && !returnToName && (
        <button type="button" className="quick-add__browse quick-add__new" onClick={nameNewBlock}>{t('quickAdd.newBlock')}</button>
      )}

      {whole === 0 ? (
        <p className="quick-add__empty" role="status">
          {t('quickAdd.noMatch', { query: query.trim() })}
        </p>
      ) : (
        <>
          {existing.length > 0 && <p className="quick-add__section">{t('quickAdd.existingBlocks')}</p>}
          <ul id="quick-add-list" ref={listRef} className="quick-add__list" role="listbox" aria-label={t('quickAdd.blocks')} onMouseDown={onListMouseDown}>
            {existing.map((block, index) => (
              <li
                key={block.id}
                id={`quick-add-existing-${index}`}
                role="option"
                className={index === safeActive ? 'quick-add__option is-active' : 'quick-add__option'}
                title={block.name}
                aria-selected={index === safeActive}
                onClick={() => joinExisting(block.id)}
                onPointerMove={(event) => onOptionPointerMove(event, index)}
              >
                <span className="quick-add__icon" style={{ '--block': paletteEntry(packs, block.type)?.colour } as CSSProperties}>
                  <BlockIcon icon={iconOf(packs, block.type)} size={16} />
                </span>
                <span className="quick-add__text">
                  <span className="quick-add__label">{block.name}</span>
                </span>
              </li>
            ))}
            {matches.map((entry, index) => (
              <li
                key={entry.type}
                id={`quick-add-option-${index}`}
                role="option"
                className={existing.length + index === safeActive ? 'quick-add__option is-active' : 'quick-add__option'}
                title={entry.description}
                aria-selected={existing.length + index === safeActive}
                onClick={() => choose(entry.type)}
                draggable={!joinsId}
                onPointerMove={(event) => onOptionPointerMove(event, existing.length + index)}
                onDragStart={(event) => onDragStart(event, entry)}
                onDragEnd={(event) => onDragEnd(event, entry)}
              >
                <span className="quick-add__icon" style={{ '--block': entry.colour } as CSSProperties}>
                  <BlockIcon icon={iconOf(packs, entry.type)} size={16} />
                </span>
                <span className="quick-add__text">
                  <span className="quick-add__label">{entry.label}</span>
                  <span className="quick-add__category">{entry.category}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="quick-add__actions">
        <button type="button" id="quick-add-browse" className="quick-add__browse" onClick={() => setBrowsing(true)}>
          <LayoutGrid size={14} aria-hidden="true" />
          <span>{t('quickAdd.browse')}</span>
        </button>
      </div>

      <p className="quick-add__foot">
        <kbd>↑</kbd>
        <kbd>↓</kbd> {t('quickAdd.hintChoose')} · <kbd>Enter</kbd> {t('quickAdd.hintAdd')}{request.connectFrom ? '' : ` · ${t('quickAdd.hintDrag')}`} · <kbd>Esc</kbd> {t('quickAdd.hintClose')}
      </p>
    </div>
  )
}
