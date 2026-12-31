import { callOf, wordsOf } from '../model/connections.ts'
import { isGroup } from '../model/groups.ts'
import type { GroupKind } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Model, ModelNode } from '../model/types.ts'

export { svgOf, svgPicture } from './exportSvgPicture.ts'

/*
 * The diagram as text: a Mermaid flowchart for wikis and chat tools. The SVG picture for anywhere an image goes is
 * drawn in `exportSvgPicture.ts` and handed on here, so that a caller asks one module for either. Both are plain
 * functions of the model, so they are tested here and need nothing from the screen. A PNG is made from the SVG in
 * the browser, where a canvas can draw it.
 */

/** How the exported picture is coloured, and how many pixels a canvas unit takes up. */
/** `legend` asks for the key to the picture under the diagram. Left out, there is none: nothing of the diagram itself is lost without it. */
export type ExportOptions = { look: 'light' | 'dark' | 'transparent'; scale: number; legend?: boolean; statedOnly?: boolean }

/** The colours and the lettering of the picture, read from the theme it is drawn in. */
export type ExportColours = {
  canvas: string
  panel: string
  ink: string
  inkSoft: string
  /** The colour of the words on a connection. */
  linkWords: string
  line: string
  link: string
  /** The mark of a block that opens another diagram, and the tint behind it. */
  accent: string
  accentSoft: string
  font: string
  /** The colour of each kind of group, as on the canvas. */
  groups: Record<GroupKind, string>
}

/** Ids Mermaid reads as something else, so a block or a group cannot be named with one. */
const MERMAID_WORDS = new Set(['end', 'subgraph', 'graph', 'flowchart', 'direction', 'style', 'class', 'classDef', 'click', 'linkStyle', 'default'])

const UNSPECIFIED_LINK_STYLE = 'stroke-dasharray: 1 5'

/* ---------------------------------------------------------------------------------------------- */
/* Mermaid                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

/** The diagram as a Mermaid flowchart. Layers are not part of Mermaid, and neither are notes, so both are left out. */
export function mermaidOf(model: Model, packs: readonly PackManifest[]): string {
  // A note has no id here, so a connection drawn to one in a file is left out too, as one to a block that is not in the diagram.
  const ids = mermaidIds(model.nodes.filter((node) => !isNote(node)))
  const lines = ['flowchart LR']
  const write = (node: ModelNode, depth: number) => {
    const indent = '  '.repeat(depth)
    const id = ids.get(node.id)
    if (id === undefined) return
    if (isGroup(node)) {
      lines.push(`${indent}subgraph ${id}["${mermaidText(node.name)}"]`)
      for (const child of childrenOf(model, node.id)) write(child, depth + 1)
      lines.push(`${indent}end`)
      return
    }
    const [open, close] = mermaidShape(packs, node.type)
    lines.push(`${indent}${id}${open}"${mermaidText(node.name)}"${close}`)
  }
  for (const node of childrenOf(model)) write(node, 1)
  // Mermaid indexes only the arrows we emit. Edges to notes or missing blocks take no index.
  const written = model.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to))
  const unspecified: number[] = []
  for (const [index, edge] of written.entries()) {
    const call = callOf(edge)
    const arrow = call === 'async' ? '-.->' : '-->'
    const edgeWords = wordsOf(edge)
    const label = edgeWords ? `|"${mermaidText(edgeWords)}"|` : ''
    lines.push(`  ${ids.get(edge.from)} ${arrow}${label} ${ids.get(edge.to)}`)
    if (call === 'unspecified') unspecified.push(index)
  }
  // Keep the dotted style independent of any custom label.
  if (unspecified.length > 0) lines.push(`  linkStyle ${unspecified.join(',')} ${UNSPECIFIED_LINK_STYLE}`)
  return `${lines.join('\n')}\n`
}

/**
 * The name each block goes by in Mermaid. Its own id when Mermaid can read it, and otherwise its
 * place in the list, which is the same wherever it is used.
 */
function mermaidIds(nodes: readonly ModelNode[]): Map<string, string> {
  return new Map(
    nodes.map((node, index) => [
      node.id,
      /^[A-Za-z_][A-Za-z0-9_-]*$/.test(node.id) && !MERMAID_WORDS.has(node.id) ? node.id : `n${index}`,
    ]),
  )
}

/** The brackets that draw a block as what it is: a store, a queue, a system of someone else's, or a plain box. */
function mermaidShape(packs: readonly PackManifest[], type: string): [open: string, close: string] {
  if (isKindOf(packs, type, 'database')) return ['[(', ')]']
  if (isKindOf(packs, type, 'queue')) return ['[[', ']]']
  if (isKindOf(packs, type, 'externalSystem')) return ['([', '])']
  return ['[', ']']
}

/** Text for Mermaid, with the characters it would read as its own written another way. */
function mermaidText(text: string): string {
  return text
    .replaceAll('&', '#amp;')
    .replaceAll('"', '#quot;')
    .replaceAll('|', '#124;')
    .replaceAll('<', '#lt;')
    .replaceAll('>', '#gt;')
    .replace(/\s+/g, ' ')
}

/** The blocks inside a group, in the order of the list. With no group, the ones at the top level. */
function childrenOf(model: Model, parentId?: string): ModelNode[] {
  return model.nodes.filter((node) => {
    if (parentId !== undefined) return node.parent === parentId
    // A block whose parent is missing, or is not a group, is at the top level.
    const parent = node.parent !== undefined ? model.nodes.find((candidate) => candidate.id === node.parent) : undefined
    return parent === undefined || !isGroup(parent)
  })
}
