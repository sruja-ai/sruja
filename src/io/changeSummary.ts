import { aboutValueOf, resolveAbout, safeHref } from '../model/about.ts'
import { diffDesigns } from './designDiff.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { packsOfEachSide } from './policyBaseline.ts'
import type { BaselineModel } from './policyBaseline.ts'
import { escapeMarkdownWords, markdownHref } from './markdownText.ts'
import { deltaBetween, deltaCountOf } from './reviewDelta.ts'
import { runRules } from '../rules/engine.ts'

/*
 * The change summary a pull request carries (roadmap #175): what the review would ask about the
 * change, said in a few lines — the dependencies that moved first, the teams they could affect, the
 * questions the change brings — with everything that stands as it was counted, not retold. Built
 * here in the browser; nothing is posted anywhere by itself. Operational links and the words beside
 * the drawing are left out on purpose: a pull request is read by people who may be outside the team.
 */

export type ChangeSummaryOptions = {
  /** Name the decisions kept beside the changed blocks, with their ADR links. Off by default. */
  includeDecisions?: boolean
  /** True when the comparison runs as a command (roadmap #177), which is not a browser and says so. */
  forCommand?: boolean
}

/** The resolved owners of one block, when any source names one. */
const teamsOf = (modelLike: Model, id: string): string[] => {
  const owner = aboutValueOf(resolveAbout(modelLike.nodes, modelLike.about, id), 'owner')
  return owner === undefined ? [] : [owner]
}

/**
 * The summary of a change between two versions of one drawing (roadmap #175). The same drawings
 * always read the same; the words name blocks by name; nothing private leaves with it.
 */
export function changeSummaryOf(before: BaselineModel, after: Model, packs: readonly PackManifest[], options: ChangeSummaryOptions = {}): string {
  const delta = deltaBetween(before, after, packs)
  const total = deltaCountOf(delta)

  const lines: string[] = ['## Architecture change summary', '']
  if (total === 0) {
    lines.push('No architectural changes: the drawing means what it meant at the last review.', '')
    if (before.checked !== undefined) lines.push(`Baseline: ${before.checked.by}’s review on ${before.checked.at}.`)
    lines.push('', options.forCommand === true ? 'Compared where the command ran; nothing was posted anywhere.' : 'Compared in this browser; nothing was posted anywhere.')
    return lines.join('\n')
  }

  if (before.checked !== undefined) lines.push(`Compared against ${before.checked.by}’s review of ${before.checked.at}.`)

  // The dependencies move first: what now reaches what, and who could feel it. Only the connections
  // that moved are asked after: the ends of a gone one come from the earlier drawing, since the later
  // one has no edge to name (the whole-PR review caught every team in the drawing being named).
  if (delta.connections.length > 0) {
    lines.push('', '### Dependencies')
    for (const line of delta.connections) lines.push(`- ${escapeMarkdownWords(line)}`)
    const diff = diffDesigns(before, after)
    const beforeById = new Map(before.nodes.map((node) => [node.id, node]))
    const touched = new Set<string>()
    for (const edge of diff.connectionsAdded) {
      touched.add(edge.from)
      touched.add(edge.to)
    }
    for (const edge of diff.connectionsRemoved) {
      const from = beforeById.get(edge.from)
      const to = beforeById.get(edge.to)
      if (from) touched.add(from.id)
      if (to) touched.add(to.id)
    }
    for (const pair of diff.connectionsChanged) {
      for (const id of [pair.before.from, pair.before.to, pair.after.from, pair.after.to]) touched.add(id)
    }
    const teams = new Set<string>()
    for (const id of touched) {
      for (const team of teamsOf(after, id)) teams.add(team)
      const was = beforeById.get(id)
      if (was) for (const team of teamsOf(before, id)) teams.add(team)
    }
    if (teams.size > 0) lines.push('', `Could affect ${[...teams].map(escapeMarkdownWords).join(', ')}.`)
  }

  if (delta.additions.length > 0) {
    lines.push('', '### Added')
    for (const name of delta.additions) lines.push(`- ${escapeMarkdownWords(name)} added`)
  }
  if (delta.removals.length > 0) {
    lines.push('', '### Removed')
    for (const name of delta.removals) lines.push(`- ${escapeMarkdownWords(name)} removed`)
  }
  if (delta.renames.length > 0) {
    lines.push('', '### Renamed')
    for (const pair of delta.renames) lines.push(`- ${escapeMarkdownWords(pair.from)} is now ${escapeMarkdownWords(pair.to)}`)
  }
  if (delta.propertyEdits.length > 0) {
    lines.push('', '### Settings')
    for (const line of delta.propertyEdits) lines.push(`- ${escapeMarkdownWords(line)}`)
  }
  if (delta.ownership.length > 0) {
    lines.push('', '### Ownership')
    for (const line of delta.ownership) lines.push(`- ${escapeMarkdownWords(line)}`)
  }
  if (delta.ruleChanges.length > 0) {
    lines.push('', '### Rules and policies')
    for (const line of delta.ruleChanges) lines.push(`- ${escapeMarkdownWords(line)}`)
  }

  if (delta.questions.new.length > 0) {
    lines.push('', '### New questions')
    for (const question of delta.questions.new) lines.push(`- ${escapeMarkdownWords(question)}`)
  }

  if (delta.questions.unverified.length > 0) {
    lines.push('', '### Unverified questions', '', 'A retry count is no longer recorded. Record it, including 0, to settle these.')
    for (const question of delta.questions.unverified) lines.push(`- ${escapeMarkdownWords(question)}`)
  }

  // Decisions kept beside the changed blocks, when they are asked for. The ADR behind a link stays authoritative.
  if (options.includeDecisions && (after.decisions ?? []).length > 0) {
    const changedIds = new Set([...diffIdsOf(before, after)])
    const relevant = (after.decisions ?? []).filter((decision) => changedIds.has(decision.target))
    if (relevant.length > 0) {
      lines.push('', '### Decisions')
      for (const decision of relevant) {
        // A link leaves only when a browser could open it: whatever else the file says stays behind.
        const href = safeHref(decision.link)
        lines.push(`- ${escapeMarkdownWords(decision.statement)}${href !== null ? ` — ${markdownHref(href)}` : ''}`)
      }
    }
  }

  // The questions that stood before and stand now are counted, not retold.
  const standing = standingQuestionsOf(before, after, packs)
  if (standing > 0) lines.push('', `${standing} existing question${standing === 1 ? '' : 's'} stand${standing === 1 ? 's' : ''} as they were.`)

  lines.push('', options.forCommand === true ? 'Compared where the command ran; nothing was posted anywhere. What the review does not check at all is in the design notes.' : 'Compared in this browser; nothing was posted anywhere. What the review does not check at all is in the design notes.')
  return lines.join('\n')
}

/** The ids of blocks that exist on both sides and differ in what they mean. */
function diffIdsOf(before: Model, after: Model): string[] {
  const beforeById = new Map(before.nodes.map((node) => [node.id, node]))
  return after.nodes.filter((node) => {
    const was = beforeById.get(node.id)
    return was !== undefined && JSON.stringify({ p: was.props, a: was.about, n: was.name }) !== JSON.stringify({ p: node.props, a: node.about, n: node.name })
  }).map((node) => node.id)
}

/** How many questions stood before the change and stand after it, unchanged. */
function standingQuestionsOf(before: Model, after: Model, packs: readonly PackManifest[]): number {
  const sides = packsOfEachSide(before, after, packs)
  const beforeQuestions = new Set(runRules(before, sides.before).map((finding) => `${finding.ruleId}:${finding.targetId}`))
  const afterQuestions = runRules(after, sides.after).map((finding) => `${finding.ruleId}:${finding.targetId}`)
  return afterQuestions.filter((key) => beforeQuestions.has(key)).length
}
