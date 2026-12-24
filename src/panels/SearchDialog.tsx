import { Search, SquareStack, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { systemDiagrams } from '../io/systemMap.ts'
import { searchSystem } from '../io/systemSearch.ts'
import type { SearchHit, SearchView } from '../io/systemSearch.ts'
import { diagramsKept, diagramsWithLive, useDiagrams } from '../state/diagrams.ts'
import { openSearchHit } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'

/**
 * The search of the whole system (spec 19, N.3), on `Ctrl/Cmd+K`. It finds blocks by name across
 * every diagram of the system on screen, not only this one. Each result names its diagram and
 * level. Choosing one opens that diagram, selects the block and brings it into view.
 */
export function SearchDialog() {
  const open = useUi((state) => state.searchOpen)
  if (!open) return null
  return <SearchDialogBox />
}

function SearchDialogBox() {
  const openId = useDiagrams((state) => state.id)
  const openName = useDiagrams((state) => state.name)
  const listing = useDiagrams((state) => state.listing)
  const openModel = useDiagram((state) => state.model)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const { hits, total } = useMemo(() => {
    void listing
    const live = diagramsWithLive(openId, openModel, diagramsKept(), openName)
    return searchSystem(systemDiagrams(live, openId), query)
  }, [openId, openName, openModel, listing, query])

  useEffect(() => {
    input.current?.focus()
  }, [])

  const choose = (hit: SearchHit) => {
    useUi.getState().setSearchOpen(false)
    void openSearchHit(hit)
  }

  // A named view is a diagram of its own: it opens by id, the way a map row does, and the search closes.
  const chooseView = (view: SearchView) => {
    useUi.getState().setSearchOpen(false)
    void useDiagrams.getState().open(view.diagramId)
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
    } else if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault()
      const hit = hits[active]
      if (hit) choose(hit)
    }
  }

  return (
    <div className="search-dialog" role="dialog" aria-label="Search the system" onKeyDown={onKeyDown}>
      <div className="search-dialog__panel">
        <div className="search-dialog__header">
          <label className="search-dialog__box">
            <Search size={16} aria-hidden="true" />
            <input
              ref={input}
              id="system-search"
              type="search"
              placeholder="Find a block"
              aria-label="Find a block in this system"
              aria-autocomplete="list"
              aria-controls="system-search-list"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActive(0)
              }}
            />
          </label>
          <IconButton label="Close" onClick={() => useUi.getState().setSearchOpen(false)}>
            <X size={16} />
          </IconButton>
        </div>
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
                {hit.why && (
                  <span className="search-dialog__why">{hit.why}</span>
                )}
              </button>
              {hit.views !== undefined && (
                <ul className="search-dialog__views" aria-label={`Views of ${hit.name}`}>
                  {hit.views.map((view) => (
                    <li key={view.diagramId}>
                      <button
                        type="button"
                        className="search-dialog__view"
                        onClick={() => chooseView(view)}
                      >
                        View: {view.label} → {view.diagramName}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <p className="search-dialog__more search-dialog__keys">
          <kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close
        </p>
        {total > hits.length && (
          <p className="search-dialog__more" role="status">
            Showing the first {hits.length} of {total} matching blocks. Type more to narrow it down.
          </p>
        )}
      </div>
    </div>
  )
}
