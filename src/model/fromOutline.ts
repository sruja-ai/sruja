import type { PackManifest } from '../packs/types.ts'
import { freshConnectionProps } from './connectionDefaults.ts'
import { OUTLINE_SOURCE } from './evidence.ts'
import { withCall } from './connections.ts'
import type { Interaction } from './connections.ts'
import { idPrefix, nextId } from './defaults.ts'
import { typeInWords } from './suggestedBlockType.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from './types.ts'

/**
 * A system described in words, as a starter drawing (story 1): an outline where each deeper line is
 * the thing its line hands its work to. The kinds are guessed from the words of each line, and what
 * cannot be guessed is a service. The review then has a drawing to ask about at once.
 *
 * The outline is not a language of its own: it is lines of names, read as a tree, and nothing more.
 * What it builds is checked against the schema like any drawing, so a line that says something odd
 * is a service, and the drawing is still valid.
 */
export function kindOfWord(name: string): string {
  return typeInWords(name) ?? 'service'
}

// Indexed by the destination line so a kind change can regenerate IDs without losing a choice.
export type OutlineInteractions = Readonly<Partial<Record<number, Interaction>>>

export type OutlineOutcome = { ok: true; model: Model } | { ok: false; trouble: string }

/**
 * What the outline names, in the order its lines say it: the name, how deep the line sits, and the
 * kind guessed for the name. The describe sheet shows this before anything is drawn, so every guess
 * can be looked at and changed while it is still only words.
 */
export function outlineKinds(text: string): { name: string; kind: string; depth: number }[] {
  return text
    .split('\n')
    .map((line) => ({ line, said: nameOf(line) }))
    .filter(({ said }) => said !== '')
    .map(({ line, said }) => ({ name: said, kind: kindOfWord(said), depth: depthOf(line) }))
}

/** How deep a line is: two spaces, or a tab, or a mark of the list, each one step. */
function depthOf(line: string): number {
  const stripped = line.replace(/^[\t ]+/, (lead) => lead.replace(/ {2}/g, '\t'))
  return (stripped.match(/^\t+/)?.[0].length ?? 0) + (/^\s*[-*•]\s*/.test(line) ? 1 : 0)
}

/** The name a line carries, without its depth or its mark of the list. */
function nameOf(line: string): string {
  return line.replace(/^[\t ]*/, '').replace(/^[-*•]\s*/, '').trim()
}

/**
 * Builds the drawing the outline says, with a kind guessed for every name. A kind the person has
 * already confirmed for a line is not guessed again: `overrides` says one kind per line of the
 * outline, in the order the lines stand, and where it says nothing — empty, or not said at all —
 * the guess stands.
 */
export function systemFromOutline(text: string, packs: readonly PackManifest[], overrides: readonly string[] = [], interactions: OutlineInteractions = {}): OutlineOutcome {
  const lines = text
    .split('\n')
    .map((line) => ({ line, said: nameOf(line) }))
    .filter(({ said }) => said !== '')

  if (lines.length === 0) return { ok: false, trouble: 'The outline says nothing yet. Write one thing a line, and put what it hands its work to on a deeper line.' }

  const nodes: ModelNode[] = []
  const edges: ModelEdge[] = []
  // The last thing said at each depth: a deeper line hands its work to the line above it.
  const stack: { depth: number; id: string; name: string; type: string }[] = []

  lines.forEach(({ line, said }, at) => {
    const depth = depthOf(line)
    const kind = overrides[at] || kindOfWord(said)
    // The ids come from the same table the rest of the app reads, so a kind that extends another
    // borrows its prefix, the way the palette does: a gateway is a service to the ids.
    const id = nextId({ ...emptyModelish(nodes, edges) }, idPrefix(packs, kind))
    const taken = new Set(nodes.map((n) => n.name))
    let name = said
    let withNumber = 2
    while (taken.has(name)) name = `${said} (${withNumber++})`
    // The kind is a guess from the words unless the person chose it in the sheet; a guess is recorded
    // as inferred, so the review asks for it to be confirmed before trusting it.
    const evidence: EvidenceRecord = overrides[at]
      ? { type: { origin: 'human', tool: OUTLINE_SOURCE } }
      : { '': { origin: 'inferred', tool: OUTLINE_SOURCE } }
    nodes.push({ id, type: kind, name, props: {}, evidence })
    const above = [...stack].reverse().find((one) => one.depth < depth)
    // A line says of its two ends what a line drawn by hand between the same kinds would say:
    // a queue is sent to, a cache read from, and a store left for the person to decide.
    if (above) {
      const suggested = freshConnectionProps(packs, above.type, kind)
      const interaction = interactions[at]
      const props = interaction ? withCall({ ...suggested, interaction }) : suggested
      edges.push({ id: `${above.id}->${id}`, from: above.id, to: id, props })
    }
    stack.push({ depth, id, name, type: kind })
  })

  const model: Model = { version: 1, nodes, edges, layout: {}, dismissed: [], packs: [{ id: 'core', version: corePackVersion(packs) }] }
  const checked = model
  return { ok: true, model: checked }
}

function emptyModelish(nodes: ModelNode[], edges: ModelEdge[]): Model {
  return { version: 1, nodes, edges, layout: {}, dismissed: [], packs: [] }
}

function corePackVersion(packs: readonly PackManifest[]): string {
  return packs.find((pack) => pack.id === 'core')?.version ?? '1.0.0'
}
