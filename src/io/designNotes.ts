import type { PackManifest } from '../packs/types.ts'
import { LIMITS } from '../panels/reviewLimits.ts'
import { questionKey, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { severityLabel } from '../rules/severity.ts'
import { findingKey } from '../rules/types.ts'
import type { Severity } from '../rules/types.ts'
import type { Model } from '../model/types.ts'
import { downloadBlob } from './importExport.ts'

/**
 * The design notes are what someone takes to the design meeting: the questions the review still asks,
 * what was put aside and why, and what the review leaves to the people in the room. They are design
 * notes, and say so themselves: not an audit, and not a compliance record.
 *
 * A question that was answered by changing the drawing is simply no longer asked, so the notes carry
 * what is open now and what was set aside; the record of what changed lives with the drawing itself.
 */

const ORDER: readonly Severity[] = ['high', 'warn', 'info']

/** What the question is about, in names: one, or several, each named. */
function aboutOf(model: Model, question: Question): string {
  const said = question.findings.map((finding) => {
    const block = model.nodes.find((node) => node.id === finding.targetId)
    if (block) return block.name
    const connection = model.edges.find((edge) => edge.id === finding.targetId)
    if (connection) {
      const from = model.nodes.find((node) => node.id === connection.from)?.name ?? connection.from
      const to = model.nodes.find((node) => node.id === connection.to)?.name ?? connection.to
      return `${from} → ${to}`
    }
    return finding.targetId
  })
  return said.join(', ')
}

function questionOf(model: Model, question: Question, noted: boolean): string {
  const about = aboutOf(model, question)
  const lines = [`- **${question.question}** — ${about}`, `  ${question.why}`]
  if (question.suggestion) lines.push(`  Advice: ${question.suggestion}`)
  if (noted) {
    const reason = model.dismissalNotes?.[questionKey(question)]
    lines.push(`  Why it was put aside: ${reason ?? 'no reason given.'}`)
  }
  return `${lines.join('\n')}\n`
}

/** The design notes as Markdown, ready to be saved or pasted into a design document. */
export function designNotesOf(model: Model, packs: readonly PackManifest[], name: string, when = new Date()): string {
  const findings = runRules(model, packs, { includeDismissed: true })
  const dismissed = new Set(model.dismissed)
  const answeredKeys = new Set((model.comments ?? []).map((comment) => comment.target))
  const cardOf = new Map<string, string>()
  for (const question of mergeFindings(findings)) {
    const key = questionKey(question)
    for (const finding of question.findings) cardOf.set(findingKey(finding), key)
  }
  const open = mergeFindings(findings.filter((finding) => !dismissed.has(findingKey(finding)) && !answeredKeys.has(cardOf.get(findingKey(finding)) ?? '')))
  const answered = mergeFindings(findings.filter((finding) => !dismissed.has(findingKey(finding)) && answeredKeys.has(cardOf.get(findingKey(finding)) ?? '')))
  const aside = mergeFindings(findings.filter((finding) => dismissed.has(findingKey(finding))))

  const lines: string[] = [
    `# Design notes — ${name}`,
    '',
    `${when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Notes from the review of this drawing in Sruja: what the rules still ask, what was put aside and why, and what the rules leave to the people in the room. They are design notes, not an audit or a compliance record.`,
    '',
    `${model.nodes.length} blocks · ${model.edges.length} connections.`,
  ]

  if (open.length > 0) {
    lines.push('', '## Open questions')
    for (const severity of ORDER) {
      const severe = open.filter((question) => question.severity === severity)
      if (severe.length === 0) continue
      lines.push('', `### ${severityLabel(severity)}`, '')
      for (const question of severe) lines.push(questionOf(model, question, false).trimEnd())
    }
  }

  if (answered.length > 0) {
    lines.push('', '## Answered', '', 'Decided, in the words that were given. The question is not asked again while its answer stands.', '')
    for (const question of answered) {
      const answer = (model.comments ?? []).find((comment) => comment.target === questionKey(question))
      lines.push(questionOf(model, question, false).trimEnd())
      lines.push(`  Answered by ${answer?.author ?? 'Someone'}: ${answer?.text ?? ''}\n`)
    }
  }

  if (aside.length > 0) {
    lines.push('', '## Put aside', '', 'Set down for now, not answered. A question brought back keeps its place above.', '')
    for (const question of aside) lines.push(questionOf(model, question, true).trimEnd())
  }

  const somewhere = new Set([...model.nodes.map((node) => node.id), ...model.edges.map((edge) => edge.id), ...cardOf.values()])
  const unplaced = (model.comments ?? []).filter((comment) => !somewhere.has(comment.target))
  if (unplaced.length > 0) {
    lines.push('', '## Comments belonging to nothing', '', 'The block, connection or question they were pinned to is gone. Take them away in the app, or keep them here.', '')
    for (const comment of unplaced) lines.push(`- **${comment.author}**: ${comment.text}`)
  }

  lines.push('', '## What the review does not check', '')
  for (const limit of LIMITS) lines.push(`- **${limit.area}** — ${limit.said}`)

  return `${lines.join('\n')}\n`
}

/** Offers the design notes as a .md file, named like a diagram file is. */
export function downloadDesignNotes(model: Model, packs: readonly PackManifest[], name: string): void {
  downloadBlob(new Blob([designNotesOf(model, packs, name)], { type: 'text/markdown' }), `design-notes-${stamp()}.md`)
}

function stamp(): string {
  const date = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`
}
