import type { PackManifest } from '../packs/types.ts'
import { idPrefix, nextId } from './defaults.ts'
import { kindOfWord } from './fromOutline.ts'
import type { OutlineOutcome } from './fromOutline.ts'
import type { Model, ModelEdge, ModelNode } from './types.ts'

/**
 * A flowchart in Mermaid's words, as a starter drawing: the boxes become blocks of the kinds the
 * same words name in an outline, and the arrows become connections, with what an arrow says written
 * on the connection. Only what a flowchart says about shapes and links is read — the directions, the
 * styles and the classes are not ours to draw — and a line that cannot be read is left out, so a
 * chart from a page that says other things too still gives what it has.
 */

/** The marks a box may be drawn with, longest first, so the shapes of two marks are read before the shapes of one. */
const MARKS: readonly (readonly [string, string])[] = [
  ['[(', ')]'],
  ['([', '])'],
  ['((', '))'],
  ['[[', ']]'],
  ['[', ']'],
  ['(', ')'],
  ['{', '}'],
]

/** The lines that say nothing about shapes or links. */
const NOT_OURS = /^(flowchart|graph)\b|^end\s*$|^subgraph\b|^classDef\b|^class\b|^style\b|^linkStyle\b|^click\b|^direction\b/i

/** An arrow, with what it says between its marks, if anything. */
const ARROW = /(?:-{2,3}>|={2,3}>|-\.-{1,2}>|-{3})\s*(?:\|([^|]*)\|)?/g

/** What a line says, once its words are heard. */
type Said = { boxes: { id: string; label?: string }[]; arrows: { from: string; to: string; label?: string }[] }

function lineOf(raw: string): Said {
  const line = raw.replace(/%%.*$/, '').trim()
  if (line === '' || NOT_OURS.test(line)) return { boxes: [], arrows: [] }
  const boxes: Said['boxes'] = []
  const arrows: Said['arrows'] = []
  if (ARROW.test(line)) {
    ARROW.lastIndex = 0
    // Each arrow joins what is said before it to what is said after it, and says it on the connection.
    // A split by the arrow keeps only its label, so the pieces stand: box, label, box, label, box…
    const pieces = line.split(ARROW)
    const parts = pieces.filter((_, at) => at % 2 === 0)
    const labels = pieces.filter((_, at) => at % 2 === 1)
    for (let at = 0; at + 1 < parts.length; at++) {
      const before = boxOf(parts[at]!)
      const after = boxOf(parts[at + 1]!)
      const label = labels[at]?.trim()
      if (before && after && before.id !== after.id) arrows.push({ from: before.id, to: after.id, label: label || undefined })
    }
    for (const part of parts) {
      const box = boxOf(part)
      if (box) boxes.push(box)
    }
    return { boxes, arrows }
  }
  const box = boxOf(line)
  if (box) boxes.push(box)
  return { boxes, arrows }
}

function boxOf(segment: string): { id: string; label?: string } | undefined {
  const said = /^([A-Za-z0-9_-]+)\s*(.*)$/.exec(segment.trim())
  if (!said) return undefined
  const id = said[1]!
  const wrapped = said[2] ?? ''
  if (wrapped === '') return { id }
  for (const [open, close] of MARKS) {
    if (wrapped.startsWith(open) && wrapped.endsWith(close)) {
      const label = wrapped
        .slice(open.length, wrapped.length - close.length)
        .trim()
        .replace(/^"(.*)"$/s, '$1')
        .trim()
      return { id, label: label || undefined }
    }
  }
  return undefined
}

/** What the whole text says: each box in the order it is first said, and each arrow between them. */
function saidOf(text: string): Said {
  const boxes: Said['boxes'] = []
  const arrows: Said['arrows'] = []
  const said = new Map<string, { id: string; label?: string }>()
  for (const raw of text.split('\n')) {
    for (const one of lineOf(raw).boxes) {
      if (!said.has(one.id)) {
        said.set(one.id, one)
        boxes.push(one)
      } else if (one.label && !said.get(one.id)!.label) {
        said.get(one.id)!.label = one.label
      }
    }
    for (const arrow of lineOf(raw).arrows) {
      // An id said only in an arrow is a box all the same, said without a label of its own.
      for (const end of [arrow.from, arrow.to]) {
        if (!said.has(end)) {
          const box = { id: end, label: undefined as string | undefined }
          said.set(end, box)
          boxes.push(box)
        }
      }
      arrows.push(arrow)
    }
  }
  return { boxes, arrows }
}

/** Each box of the flowchart, in the order it is first said, with the kind guessed from its words. The sheet shows this before anything is drawn. */
export function mermaidKinds(text: string): { name: string; kind: string; depth: number }[] {
  return saidOf(text).boxes.map((box) => ({ name: box.label ?? box.id, kind: kindOfWord(box.label ?? box.id), depth: 0 }))
}

/**
 * Builds the drawing the flowchart says, with a kind guessed for every box and a kind the person has
 * confirmed kept instead: `overrides` says one kind per box, in the order the boxes stand, and where
 * it says nothing the guess stands.
 */
export function systemFromMermaid(text: string, packs: readonly PackManifest[], overrides: readonly string[] = []): OutlineOutcome {
  const said = saidOf(text)
  if (said.boxes.length === 0) {
    return { ok: false, trouble: 'The text holds no box yet. Write each box in its own marks — Orders API — and put an arrow between the boxes.' }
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
    const node: ModelNode = { id, type: kind, name, props: {} }
    nodes.push(node)
    nodeOf.set(box.id, node)
  })

  const drawn = new Set<string>()
  for (const arrow of said.arrows) {
    const from = nodeOf.get(arrow.from)
    const to = nodeOf.get(arrow.to)
    if (!from || !to) continue
    const id = `${from.id}->${to.id}`
    if (drawn.has(id)) continue
    drawn.add(id)
    edges.push({ id, from: from.id, to: to.id, props: {}, ...(arrow.label ? { label: arrow.label } : {}) })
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
