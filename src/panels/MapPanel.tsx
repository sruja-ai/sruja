import { ChevronDown, ChevronRight, Map as MapIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LEVEL_LABEL } from '../model/levels.ts'
import { formatChecked } from '../model/checked.ts'
import { factsOf, systemMapOf } from '../io/systemMap.ts'
import type { MapRow } from '../io/systemMap.ts'
import { packRegistry } from '../packs/registry.ts'
import type { Model } from '../model/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { useDiagrams, diagramsKept, diagramsWithLive, recentDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/**
 * The Map tab of the left panel (spec 19, N.2): the system on show as a tree of every diagram its
 * blocks open, with each one's C4 level and its count of open questions. Clicking a row opens that
 * diagram; arrows move, Enter opens, left and right fold. A diagram two parents open stands under
 * both. Diagrams that belong to no system are listed after the tree, under "Not linked".
 */
export function MapPanel({ diagrams: given, focus: givenFocus }: { diagrams?: readonly StoredDiagram[]; focus?: string | null } = {}) {
  const listing = useDiagrams((state) => state.listing)
  const openId = useDiagrams((state) => state.id)
  const open = useDiagram((state) => state.model)
  const seen = useUi((state) => state.seenDiagrams)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const [cursor, setCursor] = useState<string | null>(null)
  const [ownerFilter, setOwnerFilter] = useState('')

  const diagrams = useMemo(() => given ?? diagramsWithLive(openId, open, diagramsKept()), [given, openId, open, listing])
  const owners = useMemo(() => {
    const set = new Set<string>()
    for (const diagram of diagrams) {
      for (const node of diagram.model.nodes) {
        const owner = node.about?.owner?.trim()
        if (owner) set.add(owner)
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [diagrams])
  const activeOwner = ownerFilter !== '' && owners.includes(ownerFilter) ? ownerFilter : ''
  const matchingDiagrams = useMemo(() => {
    if (activeOwner === '') return null
    const matched = new Set<string>()
    for (const diagram of diagrams) {
      if (diagram.model.nodes.some((node) => node.about?.owner?.trim() === activeOwner)) matched.add(diagram.id)
    }
    return matched
  }, [diagrams, activeOwner])

  // The tree is read from what is kept: `opens` is on the models, and each one is asked with the packs it runs with.
  // With diagrams given (as in a test), they are used as they are. The map is worked out once per change of
  // what is kept or of the diagram on screen, so every keypress does not run the rules over the whole system.
  const map = useMemo(() => {
    const focus = givenFocus !== undefined ? givenFocus : openId
    const facts = (diagram: StoredDiagram) => factsOf(diagram, packsOf, diagram.id === openId)
    return systemMapOf(diagrams, focus, facts)
  }, [diagrams, givenFocus, openId])
  void listing

  // The last five diagrams of this system that were on show, newest first (spec 19, N.2b).
  const kept = diagramsKept()
  const recent = recentDiagrams()
    .map((id) => kept.find((diagram) => diagram.id === id))
    .filter((diagram): diagram is StoredDiagram => diagram !== undefined)
    .slice(0, 5)
  const filteredRoot = useMemo(() => (map.root && matchingDiagrams ? filterTree(map.root, matchingDiagrams) : map.root), [map.root, matchingDiagrams])
  const filteredUnlinked = useMemo(
    () => (matchingDiagrams ? map.unlinked.filter((row) => matchingDiagrams.has(row.id)) : map.unlinked),
    [map.unlinked, matchingDiagrams],
  )
  const rows = flatten(filteredRoot ? [filteredRoot] : [], filteredUnlinked, folded)
  const at = cursor ?? rows.find((row) => row.row.id === openId)?.row.id ?? rows[0]?.row.id ?? null

  const openRow = (id: string) => {
    if (id === openId) return
    void useDiagrams.getState().open(id)
  }

  const toggle = (id: string, hasChildren: boolean) => {
    if (!hasChildren) return
    setFolded((before) => {
      const next = new Set(before)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (at === null) return
    const index = rows.findIndex((row) => row.row.id === at)
    const current = rows[index]
    if (!current) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setCursor(rows[Math.min(index + 1, rows.length - 1)]!.row.id)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setCursor(rows[Math.max(index - 1, 0)]!.row.id)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (current.row.children.length > 0 && folded.has(current.row.id)) toggle(current.row.id, true)
      else if (current.row.children.length > 0) setCursor(current.row.children[0]!.id)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (current.row.children.length > 0 && !folded.has(current.row.id)) toggle(current.row.id, true)
      else if (current.parent) setCursor(current.parent)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openRow(current.row.id)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setCursor(rows[0]?.row.id ?? null)
    } else if (event.key === 'End') {
      event.preventDefault()
      setCursor(rows.at(-1)?.row.id ?? null)
    }
  }

  return (
    <div className="map-panel" onKeyDown={onKeyDown}>
      {map.root === null ? (
        <p className="palette__empty" role="status">
          Open a diagram to see the system it belongs to.
        </p>
      ) : (
        <>
          <p className="panel-hint palette__hint">The diagrams of this system, and the questions each still asks.</p>
          {owners.length > 0 && (
            <div className="chips map-panel__filter" role="group" aria-label="Filter map by owner">
              <button
                type="button"
                className={activeOwner === '' ? 'chip is-on' : 'chip'}
                aria-pressed={activeOwner === ''}
                onClick={() => setOwnerFilter('')}
              >
                All
              </button>
              {owners.map((owner) => {
                const pressed = activeOwner === owner
                return (
                  <button
                    key={owner}
                    type="button"
                    className={pressed ? 'chip is-on' : 'chip'}
                    aria-pressed={pressed}
                    onClick={() => setOwnerFilter(pressed ? '' : owner)}
                  >
                    {owner}
                  </button>
                )
              })}
            </div>
          )}
          {recent.length > 0 && (
            <>
              <h3 className="palette__category map-panel__heading">Recent</h3>
              <ul className="map-tree" role="group" aria-label="Recent">
                {recent.map((diagram) => (
                  <MapTreeRow
                    key={`recent:${diagram.id}`}
                    row={{ id: diagram.id, name: diagram.name, level: diagram.model.level, questions: 0, shared: false, depthBelow: 0, children: [] }}
                    depth={0}
                    folded={false}
                    current={diagram.id === openId}
                    focused={false}
                    onToggle={() => undefined}
                    onOpen={() => openRow(diagram.id)}
                    onFocusRow={() => setCursor(diagram.id)}
                  />
                ))}
              </ul>
            </>
          )}
          <ul className="map-tree" role="tree" aria-label="System map">
            {rows
              .filter((row) => row.inTree)
              .map(({ row, depth, path }) => (
                <MapTreeRow
                  key={path}
                  row={row}
                  depth={depth}
                  folded={folded.has(row.id)}
                  current={row.id === openId}
                  focused={row.id === at}
                  unseen={!seen.includes(row.id) && row.id !== openId}
                  onToggle={() => toggle(row.id, row.children.length > 0)}
                  onOpen={() => {
                    setCursor(row.id)
                    openRow(row.id)
                  }}
                  onFocusRow={() => setCursor(row.id)}
                />
              ))}
          </ul>
          {filteredUnlinked.length > 0 && (
            <>
              <h3 className="palette__category map-panel__heading">Not linked</h3>
              <ul className="map-tree" role="group" aria-label="Not linked">
                {filteredUnlinked.map((row) => (
                  <MapTreeRow
                    key={`unlinked:${row.id}`}
                    row={row}
                    depth={0}
                    folded={false}
                    current={row.id === openId}
                    focused={row.id === at}
                    onToggle={() => undefined}
                    onOpen={() => {
                      setCursor(row.id)
                      openRow(row.id)
                    }}
                    onFocusRow={() => setCursor(row.id)}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  )
}

function MapTreeRow({
  row,
  depth,
  folded,
  current,
  focused,
  unseen = false,
  onToggle,
  onOpen,
  onFocusRow,
}: {
  row: MapRow
  depth: number
  folded: boolean
  current: boolean
  focused: boolean
  /** Not opened in this browser yet: shown in lighter type until it is (spec 19, N.2b). */
  unseen?: boolean
  onToggle: () => void
  onOpen: () => void
  onFocusRow: () => void
}) {
  const hasChildren = row.children.length > 0
  const checkedTitle = row.checked ? `${formatChecked(row.checked)}${row.stale ? ' (over 90 days ago)' : ''}` : undefined
  return (
    <li
      role="treeitem"
      aria-expanded={hasChildren ? !folded : undefined}
      aria-selected={current}
      className={['map-tree__row', current && 'is-current', row.stale && 'is-stale'].filter(Boolean).join(' ')}
    >
      <div
        className={focused ? 'map-tree__line is-focused' : 'map-tree__line'}
        style={{ paddingInlineStart: `calc(var(--space-8) + ${depth} * var(--space-14))` }}
        tabIndex={focused ? 0 : -1}
        title={checkedTitle}
        onFocus={onFocusRow}
        onClick={onOpen}
      >
        {hasChildren ? (
          <button type="button" className="map-tree__twisty" aria-label={folded ? 'Show the diagrams beneath' : 'Hide the diagrams beneath'} onClick={(event) => { event.stopPropagation(); onToggle() }}>
            {folded ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        ) : (
          <span className="map-tree__twisty map-tree__twisty--leaf" aria-hidden="true" />
        )}
        <MapIcon size={14} aria-hidden="true" className="map-tree__icon" />
        <span className={unseen ? 'map-tree__name map-tree__name--unseen' : 'map-tree__name'}>{row.name}</span>
        {row.level !== undefined && <span className="map-tree__level">{LEVEL_LABEL[row.level]}</span>}
        {row.shared && <span className="map-tree__shared">same</span>}
        {row.stale && (
          <span className="map-tree__stale" title={checkedTitle}>
            90d+
          </span>
        )}
        {row.questions > 0 && <span className="map-tree__questions">{row.questions}</span>}
      </div>
    </li>
  )
}

type FlatRow = { row: MapRow; depth: number; parent: string | null; inTree: boolean; path: string }

function filterTree(row: MapRow, matched: ReadonlySet<string>): MapRow | null {
  const children = row.children.map((child) => filterTree(child, matched)).filter((child): child is MapRow => child !== null)
  if (!matched.has(row.id) && children.length === 0) return null
  return { ...row, children }
}

function flatten(roots: readonly MapRow[], unlinked: readonly MapRow[], folded: ReadonlySet<string>): FlatRow[] {
  const out: FlatRow[] = []
  // The path, not the parent, is the key: a diagram two parents open stands under both, and its
  // children would otherwise share one key and draw twice over each other.
  const walk = (row: MapRow, depth: number, parent: string | null, path: string) => {
    out.push({ row, depth, parent, inTree: true, path })
    if (folded.has(row.id)) return
    row.children.forEach((child, index) => walk(child, depth + 1, row.id, `${path}/${index}:${child.id}`))
  }
  roots.forEach((root, index) => walk(root, 0, null, `${index}:${root.id}`))
  for (const row of unlinked) out.push({ row, depth: 0, parent: null, inTree: false, path: `unlinked:${row.id}` })
  return out
}

