import { MERMAID_SOURCE } from './evidence.ts'
import type { PackManifest } from '../packs/types.ts'
import { idPrefix, nextId } from './defaults.ts'
import { kindOfWord } from './fromOutline.ts'
import type { OutlineOutcome } from './fromOutline.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from './types.ts'

/**
 * A flowchart in Mermaid's words, as a starter drawing: the boxes become blocks of the kinds the
 * same words name in an outline, and the arrows become connections, with what an arrow says written
 * on the connection. Arrows repeated between the same two boxes in the same direction are drawn as
 * one connection, with everything they say written on it, in the order first said. Only what a
 * flowchart says about shapes and links is read — the directions, the styles and the classes are
 * not ours to draw — and a line that cannot be read is left out, so a chart from a page that says
 * other things too still gives what it has.
 */

/**
 * One box: an id, and a label in the marks of any shape a flowchart draws — `[ ]`, `( )`, `{ }`, `(( ))`, `[( )]`,
 * `{{ }}`, `>  ]`, `[/ /]` and the rest — or nothing but the id. The label is said in quotes, or without any mark of a
 * shape inside it: so a piece that is not one box, such as two boxes with a link not read between them, is no box at
 * all, and is left out rather than made into a block with a name nobody wrote.
 */
const BOX = /^([A-Za-z0-9_-]+)\s*(?:[[({>]{1,3}[/\\]?\s*(?:"([^"]*)"|([^"[\](){}]*?))\s*[/\\]?[\])}]{1,3})?$/

/** The first line of a flowchart: its word and its direction. What follows on the same line is read like any other line. */
const HEADER = /^(?:flowchart|graph)(?:\s+(?:TB|TD|BT|RL|LR))?(?=\s|$)/i

/** The first words of the other kinds of Mermaid diagram: none of them is a flowchart, and none is read as one. */
const OTHER = /^(?:sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4\w*|sankey|xychart|block-beta|packet|architecture|kanban)\b/

/** The lines that say nothing about shapes or links. */
const NOT_OURS = /^end\s*$|^subgraph\b|^classDef\b|^class\b|^style\b|^linkStyle\b|^click\b|^direction\b|^accTitle\b|^accDescr\b/i

/**
 * A link between boxes, with what it says, if anything: between pipes after it (`-->|calls|`), or inside it, said
 * apart from the dashes or tight against them (`-- calls -->`, `--calls-->`, `== writes ==>`, `-.miss.->`). An id
 * said before a link (`e1@-->`) is stepped over. Every link a flowchart draws is one: arrows, lines, dotted and
 * thick ones, either way round, and the ones ending in a circle or a cross, its label between pipes standing
 * behind the head. A head at each end (`<-->`) says the link goes both ways, and is heard as the two arrows a
 * person would have written one on a line each. A dash, equals, arrow head, or a circle or cross head said
 * tight after the opening says the link itself continues, so the words of the next link are not taken for a label.
 */
const LINK = /\s*(?:[A-Za-z0-9_-]+@)?(?:(?:--|==|-\.)(?![-=>]|[ox](?=\s|\||$))\s*(?<inside>[^|\s][^|]*?)\s*(?:-{2,}>|={2,}>|\.-*->|-{3,}|={3,}|\.-)|(?<left><|(?<=\s)[ox])?(?:-{2,}|={2,}|-\.+-)(?<right>>|[ox](?=\s|\||$)|-|=)?)\s*(?:\|(?<pipes>[^|]*)\|)?\s*/g

/** What a line says, once its words are heard. */
type Said = { boxes: { id: string; label?: string }[]; arrows: { from: string; to: string; label?: string }[] }

/** Where in a text each character stands outside every mark of a shape, every quote and every label between pipes: only there do links, `&` and `;` part what is said. */
function outside(text: string): boolean[] {
  const at: boolean[] = []
  let depth = 0
  let quoted = false
  let piped = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (!quoted && piped && char === '|') piped = false
    else if (!quoted && !piped && char === '|' && depth === 0) piped = true
    else if (!quoted && !piped && '[({'.includes(char)) depth++
    // The box of a flag opens with `>` and closes with `]`; a closing mark with nothing open is the end of such a box.
    else if (!quoted && !piped && '])}'.includes(char)) depth = Math.max(0, depth - 1)
    at.push(depth === 0 && !quoted && !piped && !'])}"'.includes(char))
  }
  return at
}

/** Splits a text on a mark, where the mark stands outside every shape and quote. */
function splitOutside(text: string, mark: string): string[] {
  const free = outside(text)
  const pieces: string[] = []
  let from = 0
  for (let at = 0; at < text.length; at++) {
    if (text[at] === mark && free[at]) {
      pieces.push(text.slice(from, at))
      from = at + 1
    }
  }
  pieces.push(text.slice(from))
  return pieces
}

function unquoted(text: string | undefined): string | undefined {
  const said = text?.trim().replace(/^"(.*)"$/, '$1').trim()
  return said || undefined
}

function lineOf(raw: string): Said {
  const line = raw.trim().replace(HEADER, '').trim()
  if (line === '' || NOT_OURS.test(line)) return { boxes: [], arrows: [] }
  // Each link joins what is said before it to what is said after it, and says its words on the connection.
  const free = outside(line)
  const parts: string[] = []
  const labels: (string | undefined)[] = []
  const boths: boolean[] = []
  let from = 0
  const links = new RegExp(LINK)
  for (let link = links.exec(line); link; link = links.exec(line)) {
    const start = link.index + link[0].length - link[0].trimStart().length
    if (!free[start]) {
      // Dashes inside a box's name can match up to the real link after the box, so the search resumes just past them.
      links.lastIndex = start + 1
      continue
    }
    parts.push(line.slice(from, link.index))
    labels.push(unquoted(link.groups?.inside ?? link.groups?.pipes))
    boths.push(link.groups?.left === '<' && link.groups?.right === '>')
    from = link.index + link[0].length
  }
  parts.push(line.slice(from))
  // `A --> B & C` is a link to each of them.
  const groups = parts.map((part) => splitOutside(part, '&').map(boxOf).filter((box) => box !== undefined))
  const arrows: Said['arrows'] = []
  for (let at = 0; at + 1 < groups.length; at++) {
    for (const before of groups[at]!) {
      for (const after of groups[at + 1]!) {
        if (before.id === after.id) continue
        arrows.push({ from: before.id, to: after.id, label: labels[at] })
        // A link with a head at both ends says the way back too, like the return arrow written out; one drawn
        // again when the drawing is built is left out, so an arrow of its own beside it is not drawn twice.
        if (boths[at]) arrows.push({ from: after.id, to: before.id, label: labels[at] })
      }
    }
  }
  return { boxes: groups.flat(), arrows }
}

function boxOf(segment: string): { id: string; label?: string } | undefined {
  // A class put on a box (`a[Orders API]:::hot`) says how it looks, not what it is.
  const said = BOX.exec(segment.trim().replace(/:::[\w-]+$/, ''))
  if (!said) return undefined
  const label = said[2] ?? said[3]
  return { id: said[1]!, label: label?.trim() || undefined }
}

/** What the whole text says: each box in the order it is first said, and each arrow between them. A text that is another kind of Mermaid diagram says it is one. */
function saidOf(text: string): Said & { other?: string } {
  const boxes: Said['boxes'] = []
  const arrows: Said['arrows'] = []
  const said = new Map<string, { id: string; label?: string }>()
  // A line can hold several statements, each ended by `;`, and a comment runs to the end of its line.
  const statements = text.split('\n').flatMap((raw) => splitOutside(raw.replace(/%%.*$/, ''), ';'))
  const first = statements.map((one) => one.trim()).find((one) => one !== '')
  const other = first !== undefined ? OTHER.exec(first)?.[0] : undefined
  if (other) return { boxes, arrows, other }
  for (const statement of statements) {
    const line = lineOf(statement)
    for (const one of line.boxes) {
      if (!said.has(one.id)) {
        said.set(one.id, one)
        boxes.push(one)
      } else if (one.label && !said.get(one.id)!.label) {
        said.get(one.id)!.label = one.label
      }
    }
    arrows.push(...line.arrows)
  }
  return { boxes, arrows }
}

/** Each box of the flowchart, in the order it is first said, with the kind guessed from its words. The sheet shows this before anything is drawn. */
export function mermaidKinds(text: string): { name: string; kind: string; depth: number }[] {
  return saidOf(text).boxes.map((box) => ({ name: box.label ?? box.id, kind: kindOfWord(box.label ?? box.id), depth: 0 }))
}

/** One line of a flowchart, two boxes and the arrow between them: the example the message for a text with no box shows, which can be copied as it stands. */
export const MERMAID_EXAMPLE = 'A[Clinic] --> B[Lab]'

/**
 * Builds the drawing the flowchart says, with a kind guessed for every box and a kind the person has
 * confirmed kept instead: `overrides` says one kind per box, in the order the boxes stand, and where
 * it says nothing the guess stands.
 */
export function systemFromMermaid(text: string, packs: readonly PackManifest[], overrides: readonly string[] = []): OutlineOutcome {
  const said = saidOf(text)
  if (said.other) {
    return { ok: false, trouble: `This is a Mermaid ${said.other}, and only a flowchart can be drawn: one that starts flowchart or graph, with boxes and the arrows between them.` }
  }
  if (said.boxes.length === 0) {
    return { ok: false, trouble: `The text holds no box yet. Write each box in square brackets and put an arrow between the boxes, like this: ${MERMAID_EXAMPLE}` }
  }

  const nodes: ModelNode[] = []
  const edges: ModelEdge[] = []
  const nodeOf = new Map<string, ModelNode>()
  const takenNames = new Set<string>()

  said.boxes.forEach((box, at) => {
    const kind = overrides[at] || kindOfWord(box.label ?? box.id)
    const id = nextId({ ...empty(nodes, edges) }, idPrefix(packs, kind))
    let name = box.label ?? box.id
    let withNumber = 2
    while (takenNames.has(name)) name = `${box.label ?? box.id} (${withNumber++})`
    takenNames.add(name)
    // The kind is guessed from the label unless the person chose it in the sheet; a guess is recorded
    // as inferred, so the review asks for it to be confirmed before trusting it.
    const evidence: EvidenceRecord = overrides[at]
      ? { type: { origin: 'human', tool: MERMAID_SOURCE } }
      : { '': { origin: 'inferred', tool: MERMAID_SOURCE } }
    const node: ModelNode = { id, type: kind, name, props: {}, evidence }
    nodes.push(node)
    nodeOf.set(box.id, node)
  })

  const drawn = new Map<string, ModelEdge>()
  const labelsWritten = new Map<string, Set<string>>()
  for (const arrow of said.arrows) {
    const from = nodeOf.get(arrow.from)
    const to = nodeOf.get(arrow.to)
    if (!from || !to) continue
    const id = `${from.id}->${to.id}`
    const connection = drawn.get(id)
    if (!connection) {
      const edge: ModelEdge = { id, from: from.id, to: to.id, props: {}, ...(arrow.label ? { label: arrow.label } : {}) }
      edges.push(edge)
      drawn.set(id, edge)
      if (arrow.label) labelsWritten.set(id, new Set([arrow.label]))
      continue
    }
    // An arrow repeated between the same two blocks in the same direction adds its words to the one
    // connection. Each exact label is written once, in the order first said; a label is never split at
    // a semicolon to compare it. A wordless repeat changes nothing, and an arrow the other way is its
    // own connection.
    const written = labelsWritten.get(id)
    if (!arrow.label || written?.has(arrow.label)) continue
    if (written) written.add(arrow.label)
    else labelsWritten.set(id, new Set([arrow.label]))
    connection.label = written ? `${connection.label}; ${arrow.label}` : arrow.label
  }

  const model: Model = { version: 1, nodes, edges, layout: {}, dismissed: [], packs: [{ id: 'core', version: corePackVersion(packs) }] }
  return { ok: true, model }
}

function empty(nodes: ModelNode[], edges: ModelEdge[]): Model {
  return { version: 1, nodes, edges, layout: {}, dismissed: [], packs: [] }
}

function corePackVersion(packs: readonly PackManifest[]): string {
  return packs.find((pack) => pack.id === 'core')?.version ?? '1.0.0'
}
