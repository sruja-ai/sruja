import type { StoredDiagram } from './storage.ts'
import type { DiagramFacet, DiagramFacets, FacetState } from './mapFacets.ts'
import type { RowFacts } from './systemMap.ts'
import type { DiagramLevel } from '../model/levels.ts'
import type { DiagramChecked, ModelNode } from '../model/types.ts'

export type { DiagramFacet, DiagramFacets, FacetState }

/*
 * The tree of one system, as the map's sidebar reads it: one row per diagram, in the order of the
 * blocks they hang from, each with its own open questions and every question beneath it. From the
 * tree come the rows the text filter leaves showing, the keys that walk them, and the letters a row
 * shows where an icon would be. All plain reading of the kept diagrams: no store, no drawing.
 */

/** One row of the tree: a diagram, with the diagrams beneath it. */
export type TreeRow = {
  id: string
  name: string
  level: DiagramLevel | undefined
  /** The label of the block in the parent this diagram expands; null for the root. */
  from: string | null
  /** The label the parent block gave this diagram as a named view; absent when it is the inside (roadmap #199). */
  view?: string
  /** This diagram's open questions. */
  owner?: string
  own: number
  counts?: RowFacts['counts']
  /** own + every diagram beneath. */
  total: number
  /** When the diagram was last marked as checked, if recorded. */
  checked?: DiagramChecked
  /** True when the diagram has a checked record older than 90 days (spec 19, N.5). */
  stale?: boolean
  /** The freshness in words (roadmap #174), as the map row read them. */
  freshness?: string[]
  /** Structured tri-state facets forwarded from `RowFacts` (`unknown` kept distinct from `false`). */
  facets?: DiagramFacets
  /** Labels of the blocks drawn inside, for the filter only. */
  inside: string[]
  children: TreeRow[]
}

/** Optional structured filter constraints combined with the text filter. */
export type FilterOptions = {
  /** Keep only rows where this facet is `true`; `unknown` and `false` do not match. */
  facet?: DiagramFacet | null
}

/** A row as the sidebar shows it: how deep it sits, the row it hangs from, whether the filter picked it, and whether it stands folded as shown. */
export type VisibleRow = { row: TreeRow; depth: number; parent: string | null; matched: boolean; folded: boolean }

type BlockIndex = {
  labels: Map<string, string>
  inside: Map<string, string | undefined>
  ownViews: Map<string, Map<string, string>>
}

type TreeIndex = {
  childrenByParent: Map<string, StoredDiagram[]>
  firstViewLabel: Map<string, string>
  blocksByParent: Map<string, BlockIndex>
}

const positionOf = (parent: StoredDiagram, blockId: string): { x: number; y: number } => {
  const place = parent.model.layout[blockId]
  return place === undefined ? { x: Number.MAX_SAFE_INTEGER, y: Number.MAX_SAFE_INTEGER } : { x: place.x, y: place.y }
}

/** Preindexes parent-to-children links, block labels, and named views once per `systemTreeOf` call. */
function indexTree(diagrams: readonly StoredDiagram[]): TreeIndex {
  const byId = new Map<string, StoredDiagram>()
  const childrenByParent = new Map<string, StoredDiagram[]>()
  const viewed = new Set<string>()
  const firstViewLabel = new Map<string, string>()

  for (const diagram of diagrams) {
    if (!byId.has(diagram.id)) byId.set(diagram.id, diagram)
    if (diagram.parent !== null) {
      const parentId = diagram.parent.diagramId
      let children = childrenByParent.get(parentId)
      if (children === undefined) {
        children = []
        childrenByParent.set(parentId, children)
      }
      children.push(diagram)
    }
    for (const node of diagram.model.nodes) {
      const views = node.views
      if (views === undefined) continue
      for (const view of views) {
        viewed.add(view.diagram)
        if (view.label !== undefined && !firstViewLabel.has(view.diagram)) {
          firstViewLabel.set(view.diagram, view.label)
        }
      }
    }
  }

  const blocksByParent = new Map<string, BlockIndex>()
  for (const [parentId, children] of childrenByParent) {
    const parent = byId.get(parentId)
    if (parent === undefined) continue

    const nodes = new Map<string, ModelNode>()
    const labels = new Map<string, string>()
    for (const node of parent.model.nodes) {
      if (!nodes.has(node.id)) {
        nodes.set(node.id, node)
        if (node.name) labels.set(node.id, node.name)
      }
    }

    const hanging = new Map<string, StoredDiagram[]>()
    for (const child of children) {
      const blockId = child.parent!.blockId
      let list = hanging.get(blockId)
      if (list === undefined) {
        list = []
        hanging.set(blockId, list)
      }
      list.push(child)
    }

    const inside = new Map<string, string | undefined>()
    const ownViews = new Map<string, Map<string, string>>()
    for (const [blockId, list] of hanging) {
      const block = nodes.get(blockId)
      const opens = block?.opens
      const opened = opens !== undefined ? list.find((one) => one.id === opens) : undefined
      inside.set(blockId, (opened ?? list.find((one) => !viewed.has(one.id)))?.id)

      if (block?.views !== undefined && block.views.length > 0) {
        const viewLabels = new Map<string, string>()
        for (const view of block.views) {
          if (!viewLabels.has(view.diagram)) viewLabels.set(view.diagram, view.label)
        }
        ownViews.set(blockId, viewLabels)
      }
    }

    children.sort((one, other) => {
      const a = positionOf(parent, one.parent!.blockId)
      const b = positionOf(parent, other.parent!.blockId)
      return a.y - b.y || a.x - b.x
    })

    blocksByParent.set(parentId, { labels, inside, ownViews })
  }

  return { childrenByParent, firstViewLabel, blocksByParent }
}

/** The named-view label a child carries when it hangs beside its block rather than as its inside. */
function viewOf(blockIndex: BlockIndex | undefined, blockId: string, childId: string, firstViewLabel: ReadonlyMap<string, string>): string | undefined {
  if (blockIndex?.inside.get(blockId) === childId) return undefined
  const own = blockIndex?.ownViews.get(blockId)?.get(childId)
  if (own !== undefined) return own
  return firstViewLabel.get(childId)
}

/**
 * The tree of one system from its root diagram: the diagrams beneath it, in the order of the blocks
 * they expand, each with its own questions and every question beneath it. `facts` says what each
 * diagram is called, its level, its checked status and how many open questions it asks. Nothing
 * when `rootId` is not among the diagrams. A circle, which the checker refuses, is cut at the
 * diagram seen twice on one way down, so the walk never turns for ever.
 */
export function systemTreeOf(diagrams: readonly StoredDiagram[], rootId: string, facts: (diagram: StoredDiagram) => RowFacts): TreeRow | null {
  const root = diagrams.find((diagram) => diagram.id === rootId)
  if (root === undefined) return null
  const index = indexTree(diagrams)
  return grow(root, null, index, facts, new Set(), undefined)
}

/** Grows one diagram into a row, with the diagrams beneath it under it. `from` is the label it expands in its parent; null at the root. `view` is the parent block's label for it when it hangs as a named view rather than the inside. */
function grow(diagram: StoredDiagram, from: string | null, index: TreeIndex, facts: (diagram: StoredDiagram) => RowFacts, seen: Set<string>, view: string | undefined): TreeRow {
  const said = facts(diagram)
  const row: TreeRow = {
    id: diagram.id,
    name: said.name,
    level: said.level,
    from,
    ...(view !== undefined ? { view } : {}),
    owner: diagram.model.about?.owner?.trim(),
    own: said.questions,
    ...(said.counts && { counts: said.counts }),
    total: 0,
    ...(said.checked ? { checked: said.checked } : {}),
    ...(said.stale ? { stale: true } : {}),
    ...(said.freshness !== undefined ? { freshness: said.freshness } : {}),
    ...(said.facets !== undefined ? { facets: said.facets } : {}),
    inside: diagram.model.nodes.map((block) => block.name),
    children: [],
  }
  // A diagram already on the way down stands as a leaf, so a circle the checker refuses ends here.
  if (seen.has(diagram.id)) {
    row.total = row.own
    return row
  }
  seen.add(diagram.id)
  const children = index.childrenByParent.get(diagram.id)
  if (children !== undefined) {
    const blockIndex = index.blocksByParent.get(diagram.id)
    row.children = children.map((child) => {
      const blockId = child.parent!.blockId
      const label = blockIndex?.labels.get(blockId) ?? blockId
      const childView = viewOf(blockIndex, blockId, child.id, index.firstViewLabel)
      return grow(child, label, index, facts, seen, childView)
    })
  }
  seen.delete(diagram.id)
  // A named view's questions count where that diagram lives, so they do not roll up through the block
  // it hangs beside: the review rolls up through containment alone (roadmap #199).
  row.total = row.own + row.children.filter((child) => child.view === undefined).reduce((sum, child) => sum + child.total, 0)
  return row
}

/**
 * The ids of the rows the filter picks, and only those: a row says the text when its name does,
 * or the block it expands does, or its view label does, or a block drawn inside it does, whatever
 * the case. When `options.facet` is given (`'blocked'` or `'changed'`), only rows whose facet is
 * `true` match, with or without text; `'unknown'` stays distinct from `false` and does not match.
 * Text that says nothing, or only spaces, with no facet picks nothing.
 */
export function filterMatches(root: TreeRow, text: string, options?: FilterOptions): ReadonlySet<string> {
  const picked = new Set<string>()
  const needle = text.trim().toLowerCase()
  const facet = options?.facet ?? null
  if (needle === '' && facet === null) return picked
  const walk = (row: TreeRow): void => {
    const textOk = needle === '' || says(row, needle)
    const facetOk = facet === null || matchesFacet(row, facet)
    if (textOk && facetOk) picked.add(row.id)
    for (const child of row.children) walk(child)
  }
  walk(root)
  return picked
}

/** Whether a row matches a structured facet filter. Unknown stays distinct from false and does not match. */
const matchesFacet = (row: TreeRow, facet: DiagramFacet): boolean => {
  if (row.facets !== undefined) return row.facets[facet] === true
  if (facet === 'blocked' && row.counts !== undefined) {
    return row.counts.proven + row.counts.unverified > 0
  }
  return false
}

/** Whether a row says the text somewhere in its name, its block, or the blocks drawn inside it. */
const says = (row: TreeRow, needle: string): boolean =>
  row.name.toLowerCase().includes(needle) || (row.from !== null && row.from.toLowerCase().includes(needle)) || (row.view !== undefined && row.view.toLowerCase().includes(needle)) || row.inside.some((label) => label.toLowerCase().includes(needle))

/**
 * The rows on show, root first and each tree branch in order: how deep each sits, the row it hangs
 * from, whether the filter picked it, and whether it stands folded as shown. A folded row hides
 * what is beneath it. With `matches`, only the picked rows and the way up to them show — and that
 * way shows even through a folded row, with `current` kept on show as well even when it was not
 * picked. A row the filter holds open like that is not folded as shown: its children are listed
 * under it, so it stands as an open parent here, whatever the held folds say.
 */
export function visibleRows(root: TreeRow, folded: ReadonlySet<string>, options?: { matches?: ReadonlySet<string> | null; current?: string | null }): VisibleRow[] {
  const matches = options?.matches ?? null
  const current = options?.current ?? null
  const rows: VisibleRow[] = []
  // With no filter every row belongs; with one, the picked rows, the one on show, and every row on the way up to them.
  // Memoize per row object so deep trees stay linear instead of re-walking subtrees.
  const keptMemo = new Map<TreeRow, boolean>()
  const kept = (row: TreeRow): boolean => {
    const known = keptMemo.get(row)
    if (known !== undefined) return known
    const value = matches === null || row.id === current || matches.has(row.id) || row.children.some(kept)
    keptMemo.set(row, value)
    return value
  }
  const walk = (row: TreeRow, depth: number, parent: string | null): void => {
    if (!kept(row)) return
    // A row folded in the held folds stands open as shown when the filter still wants one of its
    // children: what is beneath it is on the page, so its chevron and its keys say open with it.
    const shownFolded = folded.has(row.id) && !(matches !== null && row.children.some(kept))
    rows.push({ row, depth, parent, matched: matches !== null && matches.has(row.id), folded: shownFolded })
    if (!shownFolded) {
      for (const child of row.children) walk(child, depth + 1, row.id)
    }
  }
  walk(root, 0, null)
  return rows
}

/**
 * What one key asks of the rows on show: which row the cursor moves to, which row folds or opens,
 * and which row to open. Nothing when the key does none of that. The arrows hold at the first and
 * last rows; the sides fold a parent and step out of a child.
 */
export function treeKey(rows: readonly VisibleRow[], at: string, key: string, folded: ReadonlySet<string>): { cursor?: string; toggle?: string; open?: string } | null {
  const index = rows.findIndex((one) => one.row.id === at)
  if (index === -1) return null
  const here = rows[index]!
  switch (key) {
    case 'ArrowDown':
      return { cursor: rows[Math.min(index + 1, rows.length - 1)]!.row.id }
    case 'ArrowUp':
      return { cursor: rows[Math.max(index - 1, 0)]!.row.id }
    case 'ArrowRight':
      // Into a folded parent opens it; into an open one steps down to the first child still
      // showing — the first in tree order may be one the filter left out — and a leaf has nothing
      // beneath. An open parent usually has a child on the page (the rows the filter keeps keep
      // the way up to them showing), but one the filter picked, whose children all say none of
      // the words, stands open with nothing beneath it on the page: there the key does nothing,
      // as it does for a leaf, and the cursor stays where it was.
      if (here.row.children.length === 0) return null
      if (folded.has(at)) return { toggle: at }
      const next = rows.find((one) => one.parent === at)
      return next !== undefined ? { cursor: next.row.id } : null
    case 'ArrowLeft':
      // Out of an open parent folds it; out of a child steps up to the parent.
      if (here.row.children.length > 0 && !folded.has(at)) return { toggle: at }
      return here.parent === null ? null : { cursor: here.parent }
    case 'Enter':
    // Space opens the row as Enter does, and is never one of the letters typed.
    case ' ':
      return { open: at }
    case 'Home':
      return { cursor: rows[0]!.row.id }
    case 'End':
      return { cursor: rows[rows.length - 1]!.row.id }
    default:
      return null
  }
}

/**
 * The row the letters typed land on: the first row after the one on show whose name begins with
 * them, whatever the case, wrapping to the top when the end is reached. Nothing when no name
 * begins with them, or when nothing was typed.
 */
export function typeahead(rows: readonly VisibleRow[], at: string | null, typed: string): string | null {
  const needle = typed.trim().toLowerCase()
  if (needle === '') return null
  // A cursor on no row, or none at all, reads from the top.
  const start = rows.findIndex((one) => one.row.id === at) + 1
  for (let step = 0; step < rows.length; step++) {
    const one = rows[(start + step) % rows.length]!
    if (one.row.name.toLowerCase().startsWith(needle)) return one.row.id
  }
  return null
}

/**
 * The two letters a row shows where an icon would be: the first letters of the first two words, or
 * a single word's first two letters, in capitals, each word read by code points so a picture stays
 * whole. A name that says nothing reads as "?", so the badge is never empty.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => word !== '')
  if (words.length === 0) return '?'
  const first = Array.from(words[0]!)
  const letters = words.length === 1 ? first.slice(0, 2).join('') : first[0]! + Array.from(words[1]!)[0]!
  return letters.toUpperCase()
}

/** How far each level of the tree steps in, and the deepest level the steps go. */
export const INDENT_PX = 12
export const INDENT_LEVELS = 4

/** How far a row sits in from the edge, by its depth, held once the deepest level is reached. */
export function indentOf(depth: number): number {
  return Math.min(depth, INDENT_LEVELS) * INDENT_PX
}
