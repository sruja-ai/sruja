import type { PackManifest } from '../packs/types.ts'
import { LIMITS } from '../panels/reviewLimits.ts'
import { questionKey, mergeFindings, runRules } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { namesOfTargets } from './targetName.ts'
import { severityLabel } from '../rules/severity.ts'
import { findingCardKey, findingKey } from '../rules/types.ts'
import type { Severity } from '../rules/types.ts'
import { calendarToday } from '../model/today.ts'
import type { Model } from '../model/types.ts'
import { downloadBlob } from './importExport.ts'
import { safeHref } from '../model/about.ts'
import { responsibilityLines } from '../model/responsibilities.ts'
import { escapeMarkdownWords, markdownHref } from './markdownText.ts'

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
  return namesOfTargets(model, question.findings).join(', ')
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

/** What a decision was about, in names: the block, the connection, or the drawing itself. */
function targetNameOf(model: Model, target: string, diagramName: string): string {
  if (target === 'diagram') return `the drawing of ${diagramName}`
  const node = model.nodes.find((one) => one.id === target)
  if (node) return node.name
  const edge = model.edges.find((one) => one.id === target)
  if (edge) {
    const from = model.nodes.find((one) => one.id === edge.from)?.name ?? edge.from
    const to = model.nodes.find((one) => one.id === edge.to)?.name ?? edge.to
    return `the connection ${from} → ${to}`
  }
  return target
}

/** The section that says who is responsible for each aspect. Empty where nobody is named. */
function responsibleSection(model: Model): string[] {
  const lines = responsibilityLines(model.responsibilities)
  return lines.length === 0 ? [] : ['', '## Who is responsible', '', ...lines.map((line) => `- ${escapeMarkdownWords(line)}`)]
}

/** The design notes as Markdown, ready to be saved or pasted into a design document. `records` are the lines of `policyRecordNotes`. */
export function designNotesOf(model: Model, packs: readonly PackManifest[], name: string, when = new Date(), records: readonly string[] = []): string {
  const findings = runRules(model, packs, { includeDismissed: true })
  const dismissed = new Set(model.dismissed)
  const answeredKeys = new Set((model.comments ?? []).map((comment) => comment.target))
  const cardOf = new Map<string, string>()
  for (const question of mergeFindings(findings)) {
    const key = questionKey(question)
    for (const finding of question.findings) cardOf.set(findingCardKey(finding), key)
  }
  const open = mergeFindings(findings.filter((finding) => !dismissed.has(findingKey(finding)) && !answeredKeys.has(cardOf.get(findingCardKey(finding)) ?? '')))
  const answered = mergeFindings(findings.filter((finding) => !dismissed.has(findingKey(finding)) && answeredKeys.has(cardOf.get(findingCardKey(finding)) ?? '')))
  const aside = mergeFindings(findings.filter((finding) => dismissed.has(findingKey(finding))))

  const lines: string[] = [
    `# Design notes — ${name}`,
    '',
    `${when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Notes from the review of this drawing in Sruja: what the rules still ask, what was put aside and why, and what the rules leave to the people in the room. They are design notes, not an audit or a compliance record.`,
    '',
    `${model.nodes.length} ${model.nodes.length === 1 ? 'block' : 'blocks'} · ${model.edges.length} ${model.edges.length === 1 ? 'connection' : 'connections'}.`,
    ...responsibleSection(model),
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

  // The decisions kept beside what they were about (roadmap #172): the reasoning meets the next
  // engineer where the queue is. An unsafe link is left out; the ADR it would open stays authoritative.
  const decisions = model.decisions ?? []
  if (decisions.length > 0) {
    lines.push('', '## Decisions', '', 'What was decided, and why, where the next engineer will meet it. A superseded decision is kept for its reasoning.', '')
    for (const decision of decisions) {
      const about = targetNameOf(model, decision.target, name)
      const head = `- **${escapeMarkdownWords(decision.statement)}** — ${about}`
      const words = [head]
      if (decision.context) words.push(`  Why: ${escapeMarkdownWords(decision.context)}`)
      if (decision.tradeoffs) words.push(`  Trade-offs: ${escapeMarkdownWords(decision.tradeoffs)}`)
      const href = safeHref(decision.link)
      if (href) words.push(`  More: ${markdownHref(href)}`)
      if (decision.status === 'superseded') words.push('  Superseded by a later decision, kept for its reasoning.')
      if (decision.date) words.push(`  Decided ${decision.date}.`)
      lines.push(...words)
    }
  }

  lines.push(...records)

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

/** Offers the design notes as a .md file, named like a diagram file is. Returns false when the part with the policy records could not be loaded, and offers nothing then. */
export async function downloadDesignNotes(model: Model, packs: readonly PackManifest[], name: string): Promise<boolean> {
  // Most diagrams have no records, so what lists them is no part of the first load.
  const part = model.policyRecords === undefined ? undefined : await import('./policyRecordNotes.ts').catch(() => null)
  if (part === null) return false
  downloadBlob(new Blob([designNotesOf(model, packs, name, undefined, part?.policyRecordNotes(model, calendarToday()))], { type: 'text/markdown' }), `design-notes-${stamp()}.md`)
  return true
}

function stamp(): string {
  const date = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`
}
