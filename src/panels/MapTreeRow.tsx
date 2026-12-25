import { ChevronDown, ChevronRight, Map as MapIcon, MoreHorizontal } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { focusStays, selectOnOpen } from '../canvas/focusedItem.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { formatChecked } from '../model/checked.ts'
import { indentOf } from '../io/mapTree.ts'
import type { TreeRow } from '../io/mapTree.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { MENU_ARROWS, movedIndex } from './movedIndex.ts'

/** What a row's count says: its own open questions, and those with the diagrams beneath it where there are any. */
function countWordsOf(own: number, total: number): string {
  const ownWords = `${own} open question${own === 1 ? '' : 's'}`
  return own === total ? ownWords : `${ownWords} of its own, ${total} with the diagrams beneath`
}

/**
 * What the row menu asked for: to be shown or put away (`more`, `close`), or one of its items.
 * `delete` is asked before the diagram and everything beneath it go.
 */
export type MenuCommand = 'more' | 'close' | 'open' | 'rename' | 'parent' | 'delete'

/** Where a line of a row says the filter's words: how much stands before them, or -1 when it says none of them. */
const saidAt = (text: string, needle: string): number => text.toLowerCase().indexOf(needle.toLowerCase())

/** A line of a row with the filter's words marked where they stand; the line alone when it says none of them. */
function Marked({ text, at, needle }: { text: string; at: number; needle: string }) {
  if (at === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className="map-tree__hit">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  )
}

/** The box a row's name is typed anew in: Enter says the name, Escape puts the old one back, and either hands the keys to the row. */
function MapTreeRename({ row, onRename, onRenameDone }: { row: TreeRow; onRename: (name: string | null, staysOpen?: boolean) => boolean; onRenameDone: (row: string) => void }) {
  // Whether the box is already resolved: Enter or Escape finished it, so the blur that follows the
  // box away — the line taking the focus back, or the box leaving the page — reads none of it.
  const resolved = useRef(false)
  // A taken name is stored with " (2)", so the row's name does not say whether the box has saved its text. Saving the same text
  // again on a later blur could replace a newer name from another tab.
  const lastSavedText = useRef(row.name)
  // Closing the box gives up a name that could not be stored.
  useEffect(() => () => useDiagrams.setState({ refusedRename: null }), [])
  // Saves the name typed since the box last saved one. A name that could not be stored is tried again when the box is left again.
  const saveName = (value: string, staysOpen: boolean) => {
    const text = value.trim()
    const isNew = text !== '' && text !== lastSavedText.current
    const name = isNew && text !== row.name ? text : null
    const saved = staysOpen ? onRename(name, true) : onRename(name)
    if (isNew && saved) lastSavedText.current = text
  }
  return (
    <input
      id={`map-rename-${row.id}`}
      className="map-tree__rename text-input"
      autoFocus
      defaultValue={row.name}
      aria-label={`New name for ${row.name}`}
      ref={selectOnOpen}
      onFocus={() => {
        resolved.current = false
      }}
      onBlur={(event) => {
        // A rename the keys already resolved says nothing here: the box going away reads none
        // of it. A blur from a press elsewhere keeps its own course, and steals no focus. Told
        // that the focus left because the page is going away or out of sight, the box writes
        // the name and stays.
        saveName(resolved.current ? '' : event.target.value, focusStays(event))
      }}
      onClick={(event) => {
        // Placing the cursor in the box is not a click on the row.
        event.stopPropagation()
      }}
      onKeyDown={(event) => {
        // The keys are for the box alone, so the tree does not read them as its own.
        event.stopPropagation()
        // Enter and Escape finish the box where it stands, once: the name is said here, and
        // the row's line takes the focus while the box is still mounted, so the focus never
        // falls to the page for the canvas to read.
        if (event.key === 'Enter') {
          resolved.current = true
          saveName(event.currentTarget.value, false)
          onRenameDone(row.id)
        }
        if (event.key === 'Escape') {
          resolved.current = true
          onRename(null)
          onRenameDone(row.id)
        }
      }}
    />
  )
}

/** The row's menu of actions, opened by its trigger: Escape puts it away, a choice runs its own course. */
function MapTreeMenu({ row, onMenu }: { row: TreeRow; onMenu: (command: MenuCommand) => void }) {
  return (
    <div
      className="map-tree__menu"
      role="menu"
      aria-label={`Actions for ${row.name}`}
      onKeyDown={(event) => {
        // The keys are for the menu alone, so the tree does not read them as its own: Enter
        // works the item it is on, and the arrows do not walk the rows behind the menu.
        event.stopPropagation()
        // Tab puts the menu away too: the row takes the focus first, so the press goes on from there.
        if (event.key === 'Escape' || event.key === 'Tab') return onMenu('close')
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'))
        const next = movedIndex(event.key, items.findIndex((item) => item === document.activeElement), items.length, MENU_ARROWS)
        if (next === undefined) return
        event.preventDefault()
        items[next]?.focus()
      }}
    >
      <button type="button" role="menuitem" className="map-tree__menu-item" onClick={() => onMenu('open')}>
        Open
      </button>
      <button type="button" role="menuitem" className="map-tree__menu-item" onClick={() => onMenu('rename')}>
        Rename
      </button>
      {row.from !== null && (
        <button type="button" role="menuitem" className="map-tree__menu-item" onClick={() => onMenu('parent')}>
          Show block in parent
        </button>
      )}
      {row.from !== null && (
        <button type="button" role="menuitem" className="map-tree__menu-item" onClick={() => onMenu('delete')}>
          Delete diagram
        </button>
      )}
    </div>
  )
}

export function MapTreeRow({
  row,
  depth,
  matched,
  needle,
  folded,
  current,
  focused,
  unseen = false,
  renaming = false,
  menuOpen = false,
  chevronLocked = undefined,
  onRenameDone,
  onToggle,
  onOpen,
  onFocusRow,
  onMenu,
  onRename,
}: {
  row: TreeRow
  depth: number
  /** Whether the filter picked the row: its words then stand marked in the name or the block label. */
  matched: boolean
  /** The filter's words, with the spaces at the ends taken off. */
  needle: string
  folded: boolean
  current: boolean
  focused: boolean
  /** Not opened in this browser yet: shown in lighter type until it is (spec 19, N.2b). */
  unseen?: boolean
  /** The row's name is being typed anew: the name gives way to a box. */
  renaming?: boolean
  menuOpen?: boolean
  /** Why the chevron takes no press — the shown fold is not the click's to change — or nothing when it works. */
  chevronLocked?: string
  /** The rename is done from the keys: the row takes them back. */
  onRenameDone: (row: string) => void
  onToggle: () => void
  onOpen: () => void
  onFocusRow: () => void
  onMenu: (command: MenuCommand) => void
  /** The rename box is done: the name it holds, or null when it was put back. With `staysOpen`, the box was only told the focus left, and goes on standing. Returns false when the name could not be stored. */
  onRename: (name: string | null, staysOpen?: boolean) => boolean
}) {
  const hasChildren = row.children.length > 0
  const checkedTitle = row.checked ? `${formatChecked(row.checked)}${row.stale ? ' (over 90 days ago)' : ''}` : undefined
  // The count's two numbers in words: its own open questions, and those with the diagrams beneath it. A pointer reads them
  // as the title of their wrapper; a reader, from a span out of sight, since both numbers on show are hidden from the reader.
  const countWords = row.total > 0 ? countWordsOf(row.own, row.total) : undefined
  // The filter's words in the row's own words: the name says them first, then the block it expands,
  // and a row picked by a block drawn inside it says them nowhere on show.
  const nameAt = matched && needle !== '' ? saidAt(row.name, needle) : -1
  const fromAt = nameAt === -1 && matched && row.from !== null ? saidAt(row.from, needle) : -1
  return (
    <li
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={hasChildren ? !folded : undefined}
      aria-selected={current}
      data-id={row.id}
      className={['map-tree__row', current && 'is-current', row.stale && 'is-stale'].filter(Boolean).join(' ')}
    >
      <div
        className={focused ? 'map-tree__line is-focused' : 'map-tree__line'}
        style={{ paddingInlineStart: `calc(var(--space-8) + ${indentOf(depth)}px)` }}
        tabIndex={focused ? 0 : -1}
        title={row.name}
        onFocus={onFocusRow}
        onClick={onOpen}
        onContextMenu={(event) => {
          // The box that takes the new name reads the right-click itself, so the menu to paste with
          // stands where a name is pasted; the row's own menu is for the row around the box.
          if (event.target instanceof HTMLElement && event.target.closest('input') !== null) return
          event.preventDefault()
          // The menu key opens the menu on its key press. Some browsers then send this event as well, from the item that has
          // the focus by now, and it must not put the menu away again.
          if (event.target instanceof HTMLElement && event.target.closest('[role="menu"]') !== null) return
          onMenu('more')
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="map-tree__twisty"
            aria-label={folded ? 'Show the diagrams beneath' : 'Hide the diagrams beneath'}
            title={chevronLocked}
            disabled={chevronLocked !== undefined}
            aria-disabled={chevronLocked !== undefined ? true : undefined}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation()
              onToggle()
            }}
          >
            {folded ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        ) : (
          <MapIcon size={14} aria-hidden="true" className="map-tree__icon" />
        )}
        {renaming ? (
          <MapTreeRename row={row} onRename={onRename} onRenameDone={onRenameDone} />
        ) : (
          <span className={unseen ? 'map-tree__name map-tree__name--unseen' : 'map-tree__name'}>
            <Marked text={row.name} at={nameAt} needle={needle} />
          </span>
        )}
        <span className="map-tree__details">
          {row.from !== null && (
            <span className="map-tree__from">
              from <Marked text={row.from} at={fromAt} needle={needle} />
            </span>
          )}
          {row.view !== undefined && (
            <span className="map-tree__view" title={`Named view: ${row.view}`}>
              view · {row.view}
            </span>
          )}
          {row.from === null && row.level !== undefined && <span className="map-tree__level">{LEVEL_LABEL[row.level]}</span>}
          {row.stale && (
            <span className="map-tree__stale" title={checkedTitle}>
              90d+
            </span>
          )}
          {/* The count's two numbers stand in one wrapper, so one title covers both for a pointer and the tooltip does not
              start over between them. The numbers on show are hidden from the reader, who hears the words once, from a span
              out of sight: a name put on a span with no role is prohibited (ARIA 1.2), and readers vary in what they make of it. */}
          {row.total > 0 && (
            <span className="map-tree__count" title={countWords}>
              <span className="map-tree__questions" aria-hidden="true">{row.own}</span>
              {row.total !== row.own && <span className="map-tree__total" aria-hidden="true">· {row.total}</span>}
              <span className="visually-hidden">{countWords}</span>
            </span>
          )}
          {row.freshness !== undefined && freshnessMarkOf(row.freshness) !== undefined && (
            // The mark is never a press target: a press on a row is the row's own, and the freshness
            // words travel with the row's overflow menu, where touch can reach them (PR review).
            <span className="map-tree__freshness" title={row.freshness.join(' · ')} aria-label={row.freshness.join(', ')}>
              {freshnessMarkOf(row.freshness)}
            </span>
          )}
        </span>
        <button
          type="button"
          className={menuOpen ? 'map-tree__more is-open' : 'map-tree__more'}
          title={`Actions for ${row.name}`}
          // Tab reaches the actions of the row that has the focus, and of no other row.
          tabIndex={focused ? 0 : -1}
          aria-label={`Actions for ${row.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(event) => {
            event.stopPropagation()
            onMenu('more')
          }}
        >
          <MoreHorizontal size={14} aria-hidden="true" />
        </button>
        {menuOpen && <MapTreeMenu row={row} onMenu={onMenu} />}
      </div>
    </li>
  )
}

/** The one mark a row shows for its freshness (roadmap #174); the words behind it are in the title. A review that stands and matches says nothing. */
function freshnessMarkOf(freshness: readonly string[]): string | undefined {
  if (freshness.some((word) => word.startsWith('Never reviewed'))) return 'not reviewed'
  if (freshness.some((word) => word === 'Comparison unavailable')) return 'no comparison'
  const changed = freshness.find((word) => /^\d+ changes? since review$/.test(word))
  if (changed !== undefined) return `+${changed.match(/\d+/)?.[0] ?? ''}`
  if (freshness.some((word) => word.includes('partial'))) return 'partial'
  return undefined
}
