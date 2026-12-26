import { currentMapVisit, rememberMapVisit } from '../state/navHistory.ts'
import { resumeDiagram, visitOverview } from '../state/overviewNavigation.ts'
import { noRoomForPanels } from '../state/layout.ts'
import { closeDiagrams } from './diagramSidebarState.ts'
import { questionWords, blockerWords, sumReviewCounts, type ReviewCounts } from '../io/reviewCounts.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { factsOf } from '../io/systemMap.ts'
import { filterMatches, systemTreeOf, treeKey, typeahead, visibleRows } from '../io/mapTree.ts'
import type { DiagramFacet, VisibleRow } from '../io/mapTree.ts'
import { descendantIds, pathOf } from '../io/systems.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { packsOf } from '../state/peek.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { currentSystemId, diagramsWithLive, useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { usePacksReady } from '../state/packsReady.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { MapTreeRow } from './MapTreeRow.tsx'
import type { MenuCommand } from './MapTreeRow.tsx'

/** How long the letters typed one after another still count as one search. */
const TYPEAHEAD_MS = 500

/**
 * The Map tab of the left panel (spec 19, N.2, reworked by the systems change): the one system the
 * visitor is in, as a tree of every diagram its blocks open, ordered by the blocks' places on the
 * canvas, each row with its own open questions and every question beneath it. Clicking a row opens
 * that diagram; arrows move, Enter opens, left and right fold, and the letters typed walk the names.
 * Nothing of any other system is shown here; the switcher above it moves between systems, and the
 * filter box narrows the tree by text.
 */
export function MapPanel({ diagrams: given, focus: givenFocus, filter: givenFilter }: { diagrams?: readonly StoredDiagram[]; focus?: string | null; filter?: string } = {}) {
  const overview = useUi(state => state.overview)
  const openIdFromStore = useDiagrams((state) => state.id)
  const open = useDiagram((state) => state.model)
  const mapFolded = useUi((state) => state.mapFolded)
  // What the map treats as the diagram on show: the store's own, or the one the caller named (a
  // drawn-once page reads the store as it was made, so the caller's word is what there is).
  const openId = openIdFromStore !== '' ? openIdFromStore : givenFocus ?? ''

  const packsReady = usePacksReady()
  const keptDiagrams = useDiagramsKept()
  const keptSystems = useSystemsKept()
  const diagrams = useMemo(() => given ?? diagramsWithLive(openId, open, keptDiagrams), [given, openId, open, keptDiagrams])

  // The system the map shows, with its tree: the store's word (the open diagram's system, or the
  // one visited last), and its top with everything beneath it. The tree is worked out once per
  // change of what is kept or of the diagram on screen, so every keypress does not re-read it.
  const system = useMemo(() => {
    void packsReady
    const systemId = currentSystemId()
    if (systemId === null) return null
    const record = keptSystems[systemId]
    if (record === undefined) return null
    const own = diagrams.filter((diagram) => diagram.systemId === systemId)
    const facets = { blocked: 0, changed: 0 }
    const names = new Map(own.map(d => [d.id, d.name]))
    const parts = new Map<string, ReviewCounts>()
    const facts = (diagram: StoredDiagram) => {
      const row = factsOf(diagram, packsOf, diagram.id === openId)
      if (row.facets?.blocked === true) facets.blocked++
      if (row.facets?.changed === true) facets.changed++
      if (row.counts) parts.set(diagram.id, row.counts)
      return row
    }
    const root = systemTreeOf(own, record.rootDiagramId, facts)
    return { id: systemId, name: record.name, root, names, facets, counts: sumReviewCounts([...parts.values()]) }
  }, [keptSystems, diagrams, openId, packsReady])

  // The words in the filter box are the system's they were typed for: a turn to another system
  // empties them, and a diagram opened within the same one leaves them as they are. The `filter`
  // prop is only where the words start, for the drawn-once pages and the tests.
  const [facet, setFacet] = useState<DiagramFacet | null>(null)
  const available = system && system.names.size >= 8 ? system.facets : null
  const active = facet && available?.[facet] ? facet : null
  const [filterText, setFilterText] = useState(givenFilter ?? '')
  const [filterSystem, setFilterSystem] = useState(system?.id ?? null)
  if ((system?.id ?? null) !== filterSystem) {
    setFilterSystem(system?.id ?? null)
    setFilterText('')
    setFacet(null)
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
  const matches = useMemo(() => (tree === null || (!active && needle === '') ? null : filterMatches(tree, needle, { facet: active })), [tree, needle, active])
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

  const systemId = system?.id ?? ''
  const visit = useMemo(() => currentMapVisit(systemId, openId), [systemId, openId])
  const [cursor, setCursor] = useState<string | null>(visit?.cursor ?? null)
  const [cursorFor, setCursorFor] = useState(openId)
  if (cursorFor !== openId) {
    setCursorFor(openId)
    setCursor(visit?.cursor ?? null)
  }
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
    if (noRoomForPanels()) closeDiagrams()
    if (overview) {
      useUi.getState().setPaletteTab('map')
      if (id === openId) resumeDiagram()
    }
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

  const renameRow = (id: string, name: string | null, staysOpen = false) => {
    if (!staysOpen) setRenamingId(null)
    return name === null || useDiagrams.getState().rename(name, id)
  }

  // The rename done from the keys hands them back to the row, the way the menu's put-away does.
  const renameDone = (row: string) => focusRowLine(row, listRef.current)

  const rowMenu = (id: string, command: MenuCommand) => {
    if (command === 'more') {
      setMenuRow(menuRow === id ? null : id)
      return
    }
    // The menu stood down for nothing but standing down: the row takes the keys back, the way the
    // switcher's trigger does.
    if (command === 'close') {
      putMenuAway(id, listRef.current, setMenuRow)
      return
    }
    // The menu stood down for an action — opening the diagram, naming the row, showing its block
    // in the parent — runs its own course, and pulls no focus back.
    setMenuRow(null)
    if (command === 'open') openRow(id)
    else if (command === 'rename') setRenamingId(id)
    else if (command === 'parent') void useDiagrams.getState().showBlockInParent(id)
    else if (command === 'delete') {
      // The ask says how many go: the diagram and everything beneath it. The root never offers it.
      const record = keptDiagrams.find((one) => one.id === id)
      if (record !== undefined) {
        useUi.getState().setDeleting({ kind: 'diagram', diagramId: record.id, name: record.name, diagrams: 1 + descendantIds(record.id, keptDiagrams).length })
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
    // The two ways a keyboard asks for the menu of what has the focus. A Mac keyboard has no menu key.
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault()
      setMenuRow(at)
      return
    }
    const command = treeKey(rows, at, event.key, shownFolded)
    if (command !== null) {
      event.preventDefault()
      if (command.cursor !== undefined) setCursor(command.cursor)
      // The keys read the same fold lock the chevron stands behind: a toggle of a row whose shown
      // fold is not the person's — an ancestor on the way, or a row the filter holds open — would
      // write a fold that nothing on the page shows, so it does nothing instead.
      if (command.toggle !== undefined) {
        const target = rows.find((one) => one.row.id === command.toggle)
        if (target !== undefined && !foldLocked(target)) toggle(command.toggle)
      }
      if (command.open !== undefined) openRow(command.open)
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

  // Restore the sidebar independently of the canvas viewport. Ignore positions from another system.
  useLayoutEffect(() => {
    const list = listRef.current
    const panel = list?.closest('.palette')
    if (!list || !panel || !openId) return
    if (visit) panel.scrollTop = visit.scroll
    else list.querySelector(`li[data-id="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [openId, visit])

  const revision = diagrams.find(d => d.id === openId)?.savedAt
  useEffect(() => {
    const panel = listRef.current?.closest('.palette')
    if (!panel || !at || revision === undefined || !systemId) return
    const update = () => rememberMapVisit(systemId, openId, { cursor: at, scroll: Math.max(0, panel.scrollTop), revision })
    update()
    let frame = 0
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
    }
    panel.addEventListener('scroll', schedule)
    return () => {
      panel.removeEventListener('scroll', schedule)
      cancelAnimationFrame(frame)
    }
  }, [at, openId, systemId, revision, foundNone])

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
      <p className="map-panel__hint">
        {questionWords(system.counts)} in system
        {system.counts.proven + system.counts.unverified > 0 && <><br />CI blockers · {blockerWords(system.counts)}</>}
      </p>
      <MapFilter text={filterText} onText={setFilterText} />
      {available && (available.blocked + available.changed > 0) && (
        <div className="map-facets" role="group" aria-label="Filter by review status">
          {(['blocked', 'changed'] as const).map(key => available[key] > 0 && (
            <button key={key} type="button" aria-pressed={active === key} onClick={() => setFacet(active === key ? null : key)}>
              {key === 'blocked' ? 'Blocked' : 'Changed'} {available[key]}
            </button>
          ))}
        </div>
      )}
      <button className="map-panel__overview" type="button" aria-current={overview ? 'page' : undefined}
        onClick={() => {
          if (noRoomForPanels()) closeDiagrams()
          visitOverview()
        }}>Overview</button>
      {foundNone ? (
        <p className="map-panel__hint" role="status">
          {`No diagrams match ${needle}`}
          <button type="button" className="text-button map-filter__clear" onClick={() => { setFilterText(''); setFacet(null) }}>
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
                current={!overview && row.id === openId}
                focused={row.id === at}
                parentName={one.parent ? system.names.get(one.parent) : undefined}
                renaming={renamingId === row.id}
                menuOpen={menuRow === row.id}
                chevronLocked={chevronLocked}
                onToggle={() => toggle(row.id)}
                onOpen={() => openRow(row.id)}
                onFocusRow={() => setCursor(row.id)}
                onMenu={(command) => rowMenu(row.id, command)}
                onRename={(name, staysOpen) => renameRow(row.id, name, staysOpen)}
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
        if (text.trim() !== '') { event.stopPropagation(); onText('') }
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
