import { needsConfirmation } from '../model/evidence.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import type { Severity } from '../rules/types.ts'
import type { Model } from '../model/types.ts'
import type { Dossier } from '../io/dossier.ts'
import type { StoredDiagram } from '../io/storage.ts'

/*
 * What an operational reader asks of the overview: who owns each part and where to verify it,
 * which questions are waiting and why each one matters, and how fresh the reading is. Everything
 * here reads what the review, the dossier and the evidence records already say; nothing is counted
 * into a word about production, and nothing put aside is counted at all.
 */

/** Who owns a place, as the dossier reads it: the owner, and where it was read from where that was not the block's
    own. Neither is there where none is recorded. */
export type OwnerRead = { owner?: string; from?: string }

/** One waiting question of one diagram, with the places it asks about, each opening its review. */
export type QuestionRow = {
  diagramId: string
  diagramName: string
  severity: Severity
  /** The question to ask, in the words the rule gives it. */
  question: string
  /** Why it matters, in a sentence or two. */
  why: string
  /** Whether what the rule read was never confirmed by a person: a word of where it came from. */
  unconfirmed: boolean
  /** The places asked about: each jumps to the block or connection and its review. */
  targets: { targetId: string; name: string; key: string; owners?: readonly OwnerRead[] }[]
}

/** The waiting questions of the system, worst first, each precise to its diagram and target. */
export function questionRowsOf(
  diagrams: readonly { diagramId: string; name: string; questions: Question[]; nameOf(targetId: string): string }[],
  members: readonly StoredDiagram[],
  /** Who owns each place asked about, as the dossier reads it: one reading for a block, the two ends of a connection.
      Left out where nothing is read. */
  ownerOf?: (diagramId: string, targetId: string) => readonly OwnerRead[] | undefined,
): QuestionRow[] {
  const rank = { high: 0, warn: 1, info: 2 } as const
  return diagrams
    .flatMap((diagram) =>
      diagram.questions.map((question) => {
        const read = (targetId: string) => {
          const owners = ownerOf?.(diagram.diagramId, targetId)
          return owners === undefined ? {} : { owners }
        }
        return {
          diagramId: diagram.diagramId,
          diagramName: diagram.name,
          severity: question.severity,
          question: question.question,
          why: question.why,
          unconfirmed: question.findings.some((finding) => needsReview(members, diagram.diagramId, finding.targetId)),
          // The key a target hands the review is the card's on-screen name, the one the review opens,
          // marks and scrolls by — not the saved key, which no card on the screen carries alone.
          targets: question.findings.map((finding) => ({ targetId: finding.targetId, name: diagram.nameOf(finding.targetId), key: presentationKey(question), ...read(finding.targetId) })),
        }
      }),
    )
    .sort((first, second) => rank[first.severity] - rank[second.severity] || first.diagramName.localeCompare(second.diagramName))
}

/** Who owns each place a question may ask about, as the dossier reads it: one reading for a block, and the two ends of
    a connection in the direction the arrow runs. Undefined for a place the dossier does not list that is no connection. */
export function ownerReadsOf(dossier: Dossier, members: readonly StoredDiagram[]): (diagramId: string, targetId: string) => readonly OwnerRead[] | undefined {
  // A map of maps: an id may hold a space, and two joined with one would read as another pair.
  const blocks = new Map(dossier.diagrams.map((diagram) => [diagram.id, new Map(diagram.blocks.map((block) => [block.id, block] as const))]))
  const connections = new Map(members.map((diagram) => [diagram.id, new Map(diagram.model.edges.map((connection) => [connection.id, connection] as const))]))
  const read = (diagramId: string, blockId: string): OwnerRead => {
    const block = blocks.get(diagramId)?.get(blockId)
    if (block === undefined || block.owner === undefined) return {}
    return { owner: block.owner, ...(block.ownerFrom === undefined ? {} : { from: block.ownerFrom }) }
  }
  return (diagramId, targetId) => {
    if (blocks.get(diagramId)?.has(targetId)) return [read(diagramId, targetId)]
    const connection = connections.get(diagramId)?.get(targetId)
    return connection === undefined ? undefined : [read(diagramId, connection.from), read(diagramId, connection.to)]
  }
}

/** Whole-item evidence only. A recorded source does not imply verification. */
export function evidenceWordOf(members: readonly StoredDiagram[], diagramId: string, targetId: string): 'unknown' | 'unconfirmed' | 'recorded' | null {
  const diagram = members.find((one) => one.id === diagramId)
  if (!diagram) return null
  const record = (evidence: Model['nodes'][number]['evidence']) => {
    const own = evidence?.['']
    if (own === undefined) return null
    if (own.certainty === 'unknown') return 'unknown'
    return needsConfirmation(own) ? 'unconfirmed' : 'recorded'
  }
  return record(diagram.model.nodes.find((node) => node.id === targetId)?.evidence) ?? record(diagram.model.edges.find((edge) => edge.id === targetId)?.evidence)
}

function needsReview(members: readonly StoredDiagram[], diagramId: string, targetId: string) {
  const state = evidenceWordOf(members, diagramId, targetId)
  return state === 'unknown' || state === 'unconfirmed'
}

/** How fresh the reading of the system is, in one line: how many diagrams were reviewed, how long ago. */
export function freshnessWordsOf(dossier: Dossier): { said: string; stale: number; never: number } | null {
  const diagrams = dossier.diagrams
  if (diagrams.length === 0) return null
  const stale = diagrams.filter((one) => one.stale === true).length
  const never = diagrams.filter((one) => one.checked === undefined).length
  const parts: string[] = []
  if (never === diagrams.length) parts.push('no diagram of the system has been reviewed')
  else {
    const reviewed = diagrams.length - never
    parts.push(`${reviewed} of ${diagrams.length} diagram${diagrams.length === 1 ? '' : 's'} reviewed`)
    if (stale > 0) parts.push(`${stale} over 90 days since a review`)
  }
  return { said: parts.join(' · '), stale, never }
}

/** How ownership stands across the system: how many parts name a person or team, and how many name none. */
export function ownershipWordsOf(dossier: Dossier): { owned: number; unowned: number } {
  const blocks = dossier.diagrams.flatMap((diagram) => diagram.blocks)
  return { owned: blocks.filter((one) => one.owner !== undefined).length, unowned: blocks.filter((one) => one.owner === undefined).length }
}
