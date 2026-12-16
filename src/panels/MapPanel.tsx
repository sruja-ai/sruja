import { ChevronDown, ChevronRight, Map as MapIcon, MoreHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LEVEL_LABEL } from '../model/levels.ts'
import { formatChecked } from '../model/checked.ts'
import { factsOf } from '../io/systemMap.ts'
import { filterMatches, indentOf, systemTreeOf, treeKey, typeahead, visibleRows } from '../io/mapTree.ts'
import type { TreeRow, VisibleRow } from '../io/mapTree.ts'
import { descendantIds, pathOf } from '../io/systems.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { packRegistry } from '../packs/registry.ts'
import type { Model } from '../model/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { currentSystemId, diagramsWithLive, diagramsKept, systemsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/** How long the letters typed one after another still count as one search. */
const TYPEAHEAD_MS = 500

/**
 * What the row menu asked for: to be shown or put away (`more`, `close`), or one of its items.
 * `delete` is asked before the diagram and everything beneath it go.
 */
type MenuAsk = 'more' | 'close' | 'open' | 'rename' | 'parent' | 'delete'

/**
 * The Map tab of the left panel (spec 19, N.2, reworked by the systems change): the one system the
 * visitor is in, as a tree of every diagram its blocks open, ordered by the blocks' places on the
 * canvas, each row with its own open questions and every question beneath it. Clicking a row opens
 * that diagram; arrows move, Enter opens, left and right fold, and the letters typed walk the names.
 * Nothing of any other system is shown here; the switcher above it moves between systems, and the
 * filter box narrows the tree by text.
 */
export function MapPanel({ diagrams: given, focus: givenFocus, filter: givenFilter }: { diagrams?: readonly StoredDiagram[]; focus?: string | null; filter?: string } = {}) {
  const listing = useDiagrams((state) => state.listing)
  const openIdFromStore = useDiagrams((state) => state.id)
  const open = useDiagram((state) => state.model)
  const seen = useUi((state) => state.seenDiagrams)
  const mapFolded = useUi((state) => state.mapFolded)
  // What the map treats as the diagram on show: the store's own, or the one the caller named (a
  // drawn-once page reads the store as it was made, so the caller's word is what there is).
  const openId = openIdFromStore !== '' ? openIdFromStore : givenFocus ?? ''

  const diagrams = useMemo(() => given ?? diagramsWithLive(openId, open, diagramsKept()), [given, openId, open, listing])

  // The system the map shows, with its tree: the store's word (the open diagram's system, or the
  // one visited last), and its top with everything beneath it. The tree is worked out once per
  // change of what is kept or of the diagram on screen, so every keypress does not re-read it.
  const system = useMemo(() => {
    const systemId = currentSystemId()
    if (systemId === null) return null
    const record = systemsKept().systems[systemId]
    if (record === undefined) return null
    const own = diagrams.filter((diagram) => diagram.systemId === systemId)
    const facts = (diagram: StoredDiagram) => factsOf(diagram, packsOf, diagram.id === openId)
    return { id: systemId, name: record.name, root: systemTreeOf(own, record.rootDiagramId, facts) }
  }, [diagrams, openId])
  void listing

  // The words in the filter box are the system's they were typed for: a turn to another system
  // empties them, and a diagram opened within the same one leaves them as they are. The `filter`
  // prop is only where the words start, for the drawn-once pages and the tests.
  const [filterText, setFilterText] = useState(givenFilter ?? '')
  const [filterSystem, setFilterSystem] = useState(system?.id ?? null)
  if ((system?.id ?? null) !== filterSystem) {
    setFilterSystem(system?.id ?? null)
    setFilterText('')
  }

  // What this system holds folded away, with the way to the diagram on show opened over it: its
  // ancestors — and only they — show whatever the held folds say, so the tree always lands on it.
  // The row of the diagram on show is the person's own to fold: it stands on the way, but its
  // children are not the way itself, and a fold there shows at once.
  const keptOut = useMemo(() => (system === null ? [] : mapFolded[system.id] ?? []), [system, mapFolded])
  const ancestors = useMemo(() => new Set(pathOf(openId, diagrams).slice(0, -1).map((one) => one.id)), [openId, diagrams])
  const held = useMemo(() => new Set(keptOut.filter((id) => !ancestors.has(id))), [keptOut, ancestors])

  const tree = system?.root ?? null
  // The rows on show: with words in the box, only the picked rows, the one on show and the way up
  // to them; without, the whole tree.
  const needle = filterText.trim()
  const matches = useMemo(() => (tree === null || needle === '' ? null : filterMatches(tree, needle)), [tree, needle])
  const rows = useMemo(() => (tree === null ? [] : visibleRows(tree, held, { matches, current: openId })), [tree, held, matches, openId])
  // The folds the rows stand by as shown: the held ones, except a row the filter holds open by
  // keeping one of its children on the page. The chevrons and the keys read these, so a row whose
  // children show through its fold works as the open parent it shows as — ArrowRight steps into it
  // — and the held folds are never written on the filter's account.
  const shownFolded = useMemo(() => new Set(rows.filter((one) => one.folded).map((one) => one.row.id)), [rows])
  // A text that no row says empties the tree: the word of it, and the way back out, stand in its place.
  const foundNone = matches !== null && matches.size === 0

  // The fold a row shows is not always the person's to change: an ancestor stands open because the
  // way to the diagram on show runs through it, and a row the filter keeps open stands open over
  // its own fold. The chevron stands disabled for them, and the keys read this same lock, so a
  // fold is never written that nothing on the page shows.
  const foldLocked = (one: VisibleRow): boolean =>
    one.row.children.length > 0 && (ancestors.has(one.row.id) || (keptOut.includes(one.row.id) && !one.folded))

  const [cursor, setCursor] = useState<string | null>(null)
  const [menuRow, setMenuRow] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  // The row the keys and the focus work on. A cursor left on a row that is no longer showing (one
  // folded away, a diagram gone) falls back to the row on show, so the keys never dead-end.
  const at =
    cursor !== null && rows.some((one) => one.row.id === cursor)
      ? cursor
      : ((rows.find((one) => one.row.id === openId)?.row.id ?? rows[0]?.row.id) ?? null)

  const listRef = useRef<HTMLUListElement | null>(null)
  const buffer = useRef({ text: '', at: 0 })

  const openRow = (id: string) => {
    setCursor(id)
    if (id !== openId) void useDiagrams.getState().open(id)
  }

  // Folding writes the system's held rows, so they are folded again next visit.
  const toggle = (id: string) => {
    const shown = system?.id
    if (shown === undefined) return
    const now = new Set(useUi.getState().mapFolded[shown] ?? [])
    if (now.has(id)) now.delete(id)
    else now.add(id)
    useUi.getState().setMapFolded(shown, [...now])
  }

  const renameRow = (id: string, name: string | null) => {
    setRenamingId(null)
    if (name !== null) useDiagrams.getState().rename(name, id)
  }

  // The rename done from the keys hands them back to the row, the way the menu's put-away does.
  const renameDone = (row: string) => focusRowLine(row, listRef.current)

  const rowMenu = (id: string, asked: MenuAsk) => {
    if (asked === 'more') {
      setMenuRow(menuRow === id ? null : id)
      return
    }
    // The menu stood down for nothing but standing down: the row takes the keys back, the way the
    // switcher's trigger does.
    if (asked === 'close') {
      putMenuAway(id, listRef.current, setMenuRow)
      return
    }
    // The menu stood down for an action — opening the diagram, naming the row, showing its block
    // in the parent — runs its own course, and pulls no focus back.
    setMenuRow(null)
    if (asked === 'open') openRow(id)
    else if (asked === 'rename') setRenamingId(id)
    else if (asked === 'parent') void useDiagrams.getState().showBlockInParent(id)
    else if (asked === 'delete') {
      // The ask says how many go: the diagram and everything beneath it. The root never offers it.
      const record = diagramsKept().find((one) => one.id === id)
      if (record !== undefined) {
        useUi.getState().setDeleting({ kind: 'diagram', diagramId: record.id, name: record.name, diagrams: 1 + descendantIds(record.id, diagramsKept()).length })
      }
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    // A row's menu stands down first, whatever row the keys were about to move, and the row takes
    // the keys back.
    if (event.key === 'Escape' && menuRow !== null) {
      putMenuAway(menuRow, listRef.current, setMenuRow)
      return
    }
    // The row's own controls — its menu, its fold and actions buttons, its rename box — read their
    // keys themselves: Enter works the control it sits on, and the walking keys stay out of them.
    const control = event.target instanceof HTMLElement ? event.target.closest('button, input, [role="menu"]') : null
    if (control !== null) return
    if (at === null) return
    const asked = treeKey(rows, at, event.key, shownFolded)
    if (asked !== null) {
      event.preventDefault()
      if (asked.cursor !== undefined) setCursor(asked.cursor)
      // The keys read the same fold lock the chevron stands behind: a toggle of a row whose shown
      // fold is not the person's — an ancestor on the way, or a row the filter holds open — would
      // write a fold that nothing on the page shows, so it does nothing instead.
      if (asked.toggle !== undefined) {
        const target = rows.find((one) => one.row.id === asked.toggle)
        if (target !== undefined && !foldLocked(target)) toggle(asked.toggle)
      }
      if (asked.open !== undefined) openRow(asked.open)
      return
    }
    // A printable key starts, or goes on, the walk by name: the letters typed close together read
    // as one search, so "pa" lands on Payments and not on the first P. A space is no letter: it
    // opens the row, and never goes into the letters typed.
    if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      const text = (now - buffer.current.at <= TYPEAHEAD_MS ? buffer.current.text : '') + event.key
      buffer.current = { text, at: now }
      const found = typeahead(rows, at, text)
      if (found !== null) setCursor(found)
    }
  }

  // The keys move the cursor; the row it names takes the focus, but only while the person is
  // already working in the tree: opening a diagram from the canvas must not pull the focus over.
  useEffect(() => {
    const list = listRef.current
    if (list === null || at === null) return
    if (!list.contains(document.activeElement)) return
    const line = list.querySelector<HTMLElement>(`li[data-id="${CSS.escape(at)}"] > .map-tree__line`)
    line?.focus()
  }, [at])

  // A diagram newly on show comes into view with the least movement; nothing else scrolls here.
  useEffect(() => {
    const list = listRef.current
    if (list === null || openId === '') return
    list.querySelector(`li[data-id="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [openId])

  // The line of the row whose menu is open, so its own press and the press that opened it count as
  // inside: the trigger stands on the same line, and a second press there is still the toggle.
  const openLine = (row: string) => listRef.current?.querySelector<HTMLDivElement>(`li[data-id="${CSS.escape(row)}"] > .map-tree__line`) ?? null


  // The menu's first item takes the focus as soon as the menu opens, the way the switcher's and the
  // canvas's menus start, so its own keys — Escape among them — are read there first.
  useEffect(() => {
    if (menuRow === null) return
    openLine(menuRow)?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [menuRow])

  // A press anywhere outside the open menu puts it away, the way those menus close, and the row
  // takes the keys back — the press's own target then takes the focus, as the switcher's does.
  useEffect(() => {
    if (menuRow === null) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !openLine(menuRow)?.contains(event.target)) putMenuAway(menuRow, listRef.current, setMenuRow)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [menuRow])

  if (tree === null || system === null) {
    return (
      <div className="map-panel">
        <SystemSwitcher />
        <p className="map-panel__hint" role="status">
          Pick a system, or make a new one.
        </p>
      </div>
    )
  }

  return (
    <div className="map-panel">
      <SystemSwitcher />
      <MapFilter text={filterText} onText={setFilterText} />
      {foundNone ? (
        <p className="map-panel__hint" role="status">
          {`No diagrams match ${needle}`}
          <button type="button" className="text-button map-filter__clear" onClick={() => setFilterText('')}>
            Clear
          </button>
        </p>
      ) : (
        <ul ref={listRef} className="map-tree" role="tree" aria-label={system.name} onKeyDown={onKeyDown}>
          {rows.map((one) => {
            const { row, depth, matched, folded } = one
            // The chevron is only for a fold a press can change. Where the shown state is held — the
            // same lock the keys read — it stands put away from pressing, says why, and writes
            // nothing: a press there would land in the kept folds and change nothing on the page
            // until another branch opened and the row collapsed by itself.
            const chevronLocked = foldLocked(one)
              ? ancestors.has(row.id)
                ? 'On the way to the open diagram'
                : 'Held open by the filter — it folds when the filter clears'
              : undefined
            return (
              <MapTreeRow
                key={row.id}
                row={row}
                depth={depth}
                matched={matched}
                needle={needle}
                folded={folded}
                current={row.id === openId}
                focused={row.id === at}
                unseen={!seen.includes(row.id) && row.id !== openId}
                renaming={renamingId === row.id}
                menuOpen={menuRow === row.id}
                chevronLocked={chevronLocked}
                onToggle={() => toggle(row.id)}
                onOpen={() => openRow(row.id)}
                onFocusRow={() => setCursor(row.id)}
                onMenu={(asked) => rowMenu(row.id, asked)}
                onRename={(name) => renameRow(row.id, name)}
                onRenameDone={renameDone}
              />
            )
          })}
        </ul>
      )}
      {!foundNone && tree.children.length === 0 && (
        <p className="map-panel__hint" role="status">
          Zoom into a block to add detail.
        </p>
      )}
    </div>
  )
}

/**
 * Puts the caret in the map's filter box, for the Ctrl/Cmd+K chord, when the box is on the page and
 * showing (the rail can be put away, or the Blocks tab taken instead). Says whether the box took
 * the focus, so the chord can open the search over the whole system instead.
 */
export function focusMapFilter(): boolean {
  const box = document.getElementById('map-filter')
  if (box === null || box.offsetParent === null) return false
  box.focus()
  return true
}

/**
 * The box that narrows the tree to the rows that say its words: a diagram's name, the block it
 * expands, or a block drawn inside it. Esc empties the box, and a second Esc, on a box already
 * empty, hands the focus back.
 */
function MapFilter({ text, onText }: { text: string; onText: (text: string) => void }) {
  return (
    <input
      id="map-filter"
      type="search"
      className="map-filter text-input"
      placeholder="Filter diagrams"
      aria-label="Filter diagrams"
      value={text}
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        // The words go first; only a box already empty gives the key up.
        if (text.trim() !== '') onText('')
        else event.currentTarget.blur()
      }}
    />
  )
}

/** The row's line takes the keys back: the focus goes to the line of the row named, when the list stands on the page. */
const focusRowLine = (row: string, list: HTMLUListElement | null): void => {
  list?.querySelector<HTMLDivElement>(`li[data-id="${CSS.escape(row)}"] > .map-tree__line`)?.focus()
}

/** The menu put away hands the keys back to the row it stood on, the way the switcher's menu hands them back to its trigger: Escape and a press outside would otherwise leave the focus on the page, where the canvas reads the next key. */
const putMenuAway = (row: string, list: HTMLUListElement | null, putDown: (row: string | null) => void): void => {
  putDown(null)
  focusRowLine(row, list)
}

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

function MapTreeRow({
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
  onMenu: (asked: MenuAsk) => void
  /** The rename box is done: the name it holds, or null when it was put back. */
  onRename: (name: string | null) => void
}) {
  const hasChildren = row.children.length > 0
  const checkedTitle = row.checked ? `${formatChecked(row.checked)}${row.stale ? ' (over 90 days ago)' : ''}` : undefined
  // Whether the box is already resolved: Enter or Escape finished it, so the blur that follows the
  // box away — the line taking the focus back, or the box leaving the page — reads none of it.
  const resolved = useRef(false)
  // What the box says when it is done: the name typed, when it says something new; nothing when it
  // was left as it was.
  const saidName = (value: string): string | null => {
    const name = value.trim()
    return name !== '' && name !== row.name ? name : null
  }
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
          <span className="map-tree__twisty map-tree__twisty--leaf" aria-hidden="true" />
        )}
        <MapIcon size={14} aria-hidden="true" className="map-tree__icon" />
        {renaming ? (
          <input
            id={`map-rename-${row.id}`}
            className="map-tree__rename text-input"
            autoFocus
            defaultValue={row.name}
            aria-label={`New name for ${row.name}`}
            onFocus={(event) => {
              resolved.current = false
              // The whole name is selected, so typing replaces it.
              event.currentTarget.select()
            }}
            onBlur={(event) => {
              // A rename the keys already resolved says nothing here: the box going away reads none
              // of it. A blur from a press elsewhere keeps its own course, and steals no focus.
              onRename(resolved.current ? null : saidName(event.target.value))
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
                onRename(saidName(event.currentTarget.value))
                onRenameDone(row.id)
              }
              if (event.key === 'Escape') {
                resolved.current = true
                onRename(null)
                onRenameDone(row.id)
              }
            }}
          />
        ) : (
          <span className={unseen ? 'map-tree__name map-tree__name--unseen' : 'map-tree__name'}>
            <Marked text={row.name} at={nameAt} needle={needle} />
          </span>
        )}
        {row.from !== null && (
          <span className="map-tree__from">
            · from <Marked text={row.from} at={fromAt} needle={needle} />
          </span>
        )}
        {/* The level label has room only on the root row: beside a child's block label it crowded the
            name out of the row, and the name reads first. */}
        {row.from === null && row.level !== undefined && <span className="map-tree__level">{LEVEL_LABEL[row.level]}</span>}
        {row.stale && (
          <span className="map-tree__stale" title={checkedTitle}>
            90d+
          </span>
        )}
        {row.total > 0 && (
          <>
            <span className="map-tree__questions">{row.own}</span>
            {row.total !== row.own && <span className="map-tree__total">· {row.total}</span>}
          </>
        )}
        <button
          type="button"
          className={menuOpen ? 'map-tree__more is-open' : 'map-tree__more'}
          title={`Actions for ${row.name}`}
          tabIndex={-1}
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
        {menuOpen && (
          <div
            className="map-tree__menu"
            role="menu"
            aria-label={`Actions for ${row.name}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              // The keys are for the menu alone, so the tree does not read them as its own: Enter
              // works the item it is on, and the arrows do not walk the rows behind the menu.
              event.stopPropagation()
              if (event.key === 'Escape') onMenu('close')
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
        )}
      </div>
    </li>
  )
}
