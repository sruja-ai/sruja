import { useReactFlow } from '@xyflow/react'
import { Search, SquareStack } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { searchSystem } from '../io/systemSearch.ts'
import type { SearchHit } from '../io/systemSearch.ts'
import { diagramsKept } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { openSearchHit } from '../state/playback.ts'

/**
 * The search of the whole system (spec 19, N.3), on `Ctrl/Cmd+K`. It finds blocks by name across
 * every diagram of the system on screen, not only this one. Each result names its diagram and
 * level. Choosing one opens that diagram, selects the block and brings it into view.
 */
export function SearchDialog() {
  const flow = useReactFlow()
  const open = useUi((state) => state.searchOpen)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const hits = useMemo(() => (open ? searchSystem(diagramsKept(), query) : []), [open, query])

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActive(0)
      return
    }
    input.current?.focus()
  }, [open])

  useEffect(() => setActive(0), [query])

  if (!open) return null

  const choose = (hit: SearchHit) => {
    useUi.getState().setSearchOpen(false)
    void openSearchHit(hit, flow)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      useUi.getState().setSearchOpen(false)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => Math.min(index + 1, Math.max(hits.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(index - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const hit = hits[active]
      if (hit) choose(hit)
    }
  }

  return (
    <div className="search-dialog" role="dialog" aria-label="Search the system" onKeyDown={onKeyDown}>
      <div className="search-dialog__panel">
        <label className="search-dialog__box">
          <Search size={16} aria-hidden="true" />
          <input
            ref={input}
            id="system-search"
            type="search"
            placeholder="Find a block in this system"
            aria-label="Find a block in this system"
            aria-autocomplete="list"
            aria-controls="system-search-list"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {query.trim() !== '' && hits.length === 0 && (
          <p className="palette__empty" role="status">
            No block matches “{query.trim()}” in this system.
          </p>
        )}
        <ul id="system-search-list" className="search-dialog__list" role="listbox" aria-label="Blocks">
          {hits.map((hit, index) => (
            <li key={`${hit.diagramId}:${hit.blockId}`}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={index === active ? 'search-dialog__hit is-active' : 'search-dialog__hit'}
                onClick={() => choose(hit)}
                onMouseEnter={() => setActive(index)}
              >
                <SquareStack size={14} aria-hidden="true" />
                <span className="search-dialog__name">{hit.name}</span>
                <span className="search-dialog__where">
                  {hit.diagramName}
                  {hit.level !== undefined ? ` · ${hit.level}` : ''}
                  {hit.kind === 'stand-in' ? ' · stand-in' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
