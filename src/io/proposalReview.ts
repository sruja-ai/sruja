import { describeConnection } from '../model/connections.ts'
import { matchingBlocks, relevantChecks } from '../model/draft.ts'
import { readExternalUrl } from '../model/externalLinks.ts'
import type { HostedDraft } from './hostedDraft.ts'
import { escapeMarkdownWords } from './markdownText.ts'

// A draft can contain arbitrary model output. Keep each field on one line and
// suppress HTML, mentions, autolinks and formatting in the reviewer's document.
function words(value: string) {
  const text = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim()
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return escapeMarkdownWords(text).replaceAll('~', '&#126;').replaceAll('$', '&#36;')
    .replaceAll('@', '&#64;').replaceAll('://', '&#58;//').replace(/www\./gi, s => s.slice(0, 3) + '&#46;')
}

// Keep addresses copyable as literal text. Never include credentials, query
// parameters or fragments, even if a caller bypasses hosted draft validation.
function reference(url: string) {
  const read = readExternalUrl(url)
  return read.ok && read.url === url && /^https:\/\/[^/]/.test(url) && !/[\\`<>?#]/.test(url) ? '`' + url + '`' : 'Address withheld'
}

/** A companion to the proposed diagram, with only the review checks the user kept. */
export function proposalReview(draft: HostedDraft): string {
  const claims = [...draft.blocks, ...draft.connections]
  const cited = claims.filter(item => item.source).length
  const lines = [
    '# Architecture proposal — ' + words(draft.title),
    '',
    '**Decision pending** · AI draft for human review',
    '',
    '**Proposal** — ' + words(draft.proposal),
    '',
    '## Evidence and assumptions',
    '',
    `- **Observed behavior** — ${cited} of ${claims.length} components and connections cite a source. Check the current code or diagram before marking any behavior as observed.`,
    '- **Assumptions** — Treat uncited details as assumptions. Identify which parts are new and which should already exist.',
    '',
    '## Components',
    '',
  ]
  const names = new Map<string, string>()
  const labels = draft.blocks.map(block => words(block.name))
  for (const [index, block] of draft.blocks.entries()) {
    const name = labels[index]!
    const label = labels.indexOf(name) !== labels.lastIndexOf(name) ? name + ' (' + words(block.id) + ')' : name
    names.set(block.id, label)
    lines.push('- **' + label + '** · ' + words(block.type))
    if (block.source) lines.push('  - Source to verify — ' + words(block.source))
    if (block.docsUrl) lines.push('  - Documentation — ' + reference(block.docsUrl))
    if (block.schemaUrl) lines.push('  - Database schema — ' + reference(block.schemaUrl))
  }

  lines.push('', '## Dependencies', '')
  if (!draft.connections.length) lines.push('No connections were supplied. Check whether any dependencies are missing.')
  for (const edge of draft.connections) {
    const description = describeConnection({ props: { interaction: edge.interaction ?? 'unspecified' } },
      names.get(edge.from)!, names.get(edge.to)!)
    lines.push('- ' + description + (edge.label ? ' — ' + words(edge.label) : ''))
    if (edge.source) lines.push('  - Source to verify — ' + words(edge.source))
  }

  lines.push('', '## Open questions', '')
  if (!draft.questions?.length) lines.push('What would change the decision if an assumption proves wrong?')
  else for (const question of draft.questions) lines.push('- [ ] ' + words(question))

  const checks = relevantChecks(draft)
  if (checks.length) {
    lines.push('', '## Advisory checks', '')
    for (const check of checks) {
      const targets = matchingBlocks(draft, check).map(block => names.get(block.id)).join(', ')
      lines.push('- [ ] **' + targets + '** — ' + words(check.question), '  - Why it matters — ' + words(check.why))
      if (check.suggestion) lines.push('  - How to check — ' + words(check.suggestion))
    }
  }

  lines.push('', '## Human review', '',
    '- **Owner** — Who will implement the change and resolve the open questions?',
    '- **Reviewer** — Who can verify the affected systems and dependencies?',
    '- **Verification** — Record what you observed, the source revision and a test result. Which assumptions remain?',
    '- **Decision** — Record the outcome, rationale and follow-up work alongside the diagram.', '')
  return lines.join('\n')
}
