import { Search } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { BlockIcon } from './icons.tsx'
import { startSizeOf } from '../model/blockText.ts'
import { besideBlock, clearAt } from '../model/overlaps.ts'
import { iconOf, searchPalette, suggestionsFor } from '../packs/resolve.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { showAdded } from './focus.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { QuickAdd } from '../state/ui.ts'

/** How wide the box is. Its height depends on the list, so that is measured. */
const BOX_WIDTH = 268

/**
 * A search box on the canvas for adding a block. It opens where the pointer is when a letter or a
 * slash is typed, or where a connection was dropped on empty canvas. Enter adds the block that is
 * highlighted: where it was asked for, or beside the block it was dropped from and joined to it.
 */
export function QuickAdd() {
  const request = useUi((state) => state.quickAdd)
  // A new request is a new box, seeded with what was typed to open it.
  if (!request) return null
  return <QuickAddBox key={`${request.x},${request.y},${request.query},${request.connectFrom ?? ''}`} request={request} />
}

function QuickAddBox({ request }: { request: QuickAdd }) {
  const packs = useDiagram((state) => state.packs)
  const model = useDiagram((state) => state.model)
  // The block the new one is joined to, when there is one.
  const joinsId = request.connectFrom
  const joins = useDiagram((state) => (joinsId ? (state.model.nodes.find((node) => node.id === joinsId)?.name ?? null) : null))
  const root = useRef<HTMLDivElement>(null)
  const flow = useReactFlow()
  const [query, setQuery] = useState(request.query)
  const [active, setActive] = useState(0)
  const [height, setHeight] = useState(0)
  // With nothing typed and a block to join to, what usually comes after that block comes first.
  const matches = useMemo(() => {
    const entries = searchPalette(packs, query)
    const node = joinsId ? model.nodes.find((candidate) => candidate.id === joinsId) : undefined
    if (query.trim() !== '' || !node) return entries
    const rank = new Map(suggestionsFor(packs, node.type).map((suggestion, index) => [suggestion.type, index]))
    return entries.toSorted((a, b) => (rank.get(a.type) ?? entries.length) - (rank.get(b.type) ?? entries.length))
  }, [packs, query, joinsId, model])

  // The box is as tall as its list, so it is measured again whenever the list or the note changes,
  // before anything is painted.
  useLayoutEffect(() => setHeight(root.current?.offsetHeight ?? 0), [matches, joins])

  const close = () => {
    // The keyboard goes back to the drawing: the box is opened by a key, its input is unmounted
    // here, and left alone the focus falls to the body with nothing saying where the next key
    // went. The canvas surface takes it, the way beginning a new system gives it the keys.
    if (typeof document !== 'undefined') document.querySelector<HTMLElement>('.app__canvas')?.focus()
    useUi.getState().setQuickAdd(null)
  }

  // A click anywhere else puts the box away.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])

  const choose = (entry: PaletteEntry) => {
    const diagram = useDiagram.getState()
    const joinsId = request.connectFrom
    const size = startSizeOf(diagram.model, packs, entry.type)
    // Centred where it was asked for, at the first clear place near it, or beside the block it joins.
    const at = request.placeAt
      ? clearAt(diagram.model, { x: request.placeAt.x - size.w / 2, y: request.placeAt.y - size.h / 2 }, size)
      : joinsId
        ? besideBlock(diagram.model, joinsId, entry.type, packs)
        : undefined
    if (!at) return close()

    // Opening the empty canvas picker is reversible. Only a selection opts into editing.
    const ui = useUi.getState()
    if (request.fromEmptyCanvas && ui.viewOnly) ui.toggleViewOnly()
    const id = diagram.addBlock(entry.type, at, joinsId)
    // Beside a block near the edge of the view, or under what it had to clear, it can land out of sight: the view moves to show it.
    showAdded(flow, id)
    useUi.getState().select({ nodes: [id] })
    useUi.getState().noteUsed(entry.type)
    close()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => Math.min(index + 1, matches.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const entry = matches[active]
      if (entry) choose(entry)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
      // The empty canvas remounts once the picker closes.
      if (request.fromEmptyCanvas) requestAnimationFrame(() => document.getElementById('empty-add-block')?.focus())
    }
  }

  const x = request.fromEmptyCanvas ? request.x - BOX_WIDTH / 2 : request.x
  const y = request.fromEmptyCanvas ? request.y - height / 2 : request.y
  const left = Math.max(8, Math.min(x, window.innerWidth - BOX_WIDTH - 8))
  const top = Math.max(8, Math.min(y, window.innerHeight - height - 8))

  return (
    <div className="quick-add" style={{ left, top }} ref={root} role="dialog" aria-label="Add a block">
      <label className="quick-add__field">
        <Search size={16} aria-hidden="true" />
        <input
          id="quick-add-search"
          autoFocus
          type="text"
          value={query}
          placeholder="Add a block"
          aria-label="Search for a block to add"
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
      </label>

      {joins && (
        <p className="quick-add__note">
          Joined from <strong>{joins}</strong>
        </p>
      )}

      {matches.length === 0 ? (
        <p className="quick-add__empty" role="status">
          No block matches "{query.trim()}".
        </p>
      ) : (
        <ul className="quick-add__list" role="listbox" aria-label="Blocks">
          {matches.map((entry, index) => (
            <li key={entry.type} role="option" aria-selected={index === active} onPointerEnter={() => setActive(index)}>
              <button type="button" className={index === active ? 'quick-add__option is-active' : 'quick-add__option'} onClick={() => choose(entry)} title={entry.description}>
                <span className="quick-add__icon" style={{ '--block': entry.colour } as CSSProperties}>
                  <BlockIcon icon={iconOf(packs, entry.type)} size={16} />
                </span>
                <span className="quick-add__text">
                  <span className="quick-add__label">{entry.label}</span>
                  <span className="quick-add__category">{entry.category}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="quick-add__foot">
        <kbd>↑</kbd>
        <kbd>↓</kbd> choose · <kbd>Enter</kbd> add · <kbd>Esc</kbd> close
      </p>
    </div>
  )
}
