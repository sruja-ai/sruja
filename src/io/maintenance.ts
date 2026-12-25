import { aboutValueOf, resolveAbout } from '../model/about.ts'
import { formatCheckedDate, isCheckedStale } from '../model/checked.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { freshnessOf } from './freshness.ts'
import type { ShareRecord } from './shareRecords.ts'
import type { StoredDiagram } from './storage.ts'
import { systemsOf } from './systemMap.ts'

const LINK_NOTICE_MS = 14 * 24 * 60 * 60 * 1000

// The order also determines the order of systems and of reasons within them.
export const ATTENTION_LABELS = {
  'expiring-link': 'Link ending soon',
  'overdue-review': 'Overdue review',
  'changed-review': 'Changed since review',
  'missing-owner': 'No system owner',
  'never-reviewed': 'Never reviewed',
  'unknown-review-date': 'Review date not known',
  'unavailable-review': 'Comparison unavailable',
  'unreadable-review': 'Unreadable saved review',
  deployment: 'Deployment differences',
} as const

export type AttentionKind = keyof typeof ATTENTION_LABELS

type DiagramReference = { diagramId: string; diagramName: string }

export type AttentionReason = DiagramReference & (
  | { kind: 'expiring-link'; expiresAt: string; isTeamLink?: true }
  | { kind: 'overdue-review'; by: string; at: string }
  | { kind: 'unknown-review-date'; by: string }
  | { kind: 'changed-review'; count: number }
  | { kind: 'deployment'; count: number; at: string; scope: string; partial: boolean }
  | { kind: Exclude<AttentionKind, 'expiring-link' | 'overdue-review' | 'unknown-review-date' | 'changed-review' | 'deployment'> }
)

export type AttentionSystem = {
  id: string
  name: string
  owner: string | undefined
  reasons: AttentionReason[]
}

const displayOrder = Object.keys(ATTENTION_LABELS)

function urgency(kind: AttentionKind): number {
  if (kind === 'expiring-link') return 0
  if (kind === 'overdue-review' || kind === 'changed-review') return 1
  return 2
}

/** Returns what a reason says. A date from another year than `now` has its year. */
export function reasonWords(reason: AttentionReason, now = new Date()): string {
  switch (reason.kind) {
    case 'expiring-link': {
      const day = formatCheckedDate(reason.expiresAt, now)
      return reason.isTeamLink ? `The team link ends on ${day}. Publish again to keep it open.` : `A link made in this browser ends on ${day}.`
    }
    case 'overdue-review': return `Review is overdue. The last was by ${reason.by} on ${formatCheckedDate(reason.at, now)}.`
    case 'changed-review': return `${reason.count} change${reason.count === 1 ? '' : 's'} since review`
    case 'unknown-review-date': return `The date of the last review, by ${reason.by}, is not known.`
    case 'missing-owner': return 'No owner is named for this system.'
    case 'never-reviewed': return 'Never reviewed'
    case 'unavailable-review': return 'Comparison unavailable. This diagram has no saved review to compare.'
    case 'unreadable-review': return 'Comparison unavailable because the saved review could not be read.'
    case 'deployment': {
      const snapshot = reason.partial ? 'Partial snapshot' : 'Snapshot'
      const date = Number.isNaN(Date.parse(reason.at)) ? 'date unknown' : 'from ' + formatCheckedDate(reason.at, now)
      const next = reason.partial ? ' Compare a complete snapshot before removing anything.' : ''
      return `${reason.count} unresolved deployment difference${reason.count === 1 ? '' : 's'} in ${reason.scope}. ${snapshot} ${date}.${next}`
    }
  }
}

const reference = (diagram: StoredDiagram): DiagramReference => ({ diagramId: diagram.id, diagramName: diagram.name })
const hasNodes = (diagram: StoredDiagram): boolean => diagram.model.nodes.length > 0

function isEndingSoon(expiresAt: string, now: number): boolean {
  const remaining = Date.parse(expiresAt) - now
  return remaining > 0 && remaining <= LINK_NOTICE_MS
}

function diagramReasons(
  diagram: StoredDiagram,
  packs: readonly PackManifest[],
  share: Pick<ShareRecord, 'expiresAt'> | null,
  teamLinkEnd: string | null,
  now: number,
): AttentionReason[] {
  const reasons: AttentionReason[] = []
  const about = reference(diagram)
  if (hasNodes(diagram)) {
    const fresh = freshnessOf(diagram.model, packs)
    if (fresh.reviewed === 'never') reasons.push({ ...about, kind: 'never-reviewed' })
    else if (Number.isNaN(Date.parse(fresh.reviewed.at))) reasons.push({ ...about, kind: 'unknown-review-date', by: fresh.reviewed.by })
    else if (isCheckedStale(fresh.reviewed, now)) reasons.push({ ...about, kind: 'overdue-review', ...fresh.reviewed })
    if (fresh.changedSince > 0) reasons.push({ ...about, kind: 'changed-review', count: fresh.changedSince })
    if (fresh.baselineUnreadable) reasons.push({ ...about, kind: 'unreadable-review' })
    else if (fresh.comparisonUnavailable) reasons.push({ ...about, kind: 'unavailable-review' })
  }
  // A snapshot may contain additions even when this drawing is still empty.
  const deployed = diagram.model.deployed
  if (deployed?.last && deployed.last.unresolved > 0) {
    const { unresolved, partial, at } = deployed.last
    reasons.push({ ...about, kind: 'deployment', count: unresolved, scope: deployed.scope, partial, at })
  }
  if (share && isEndingSoon(share.expiresAt, now)) reasons.push({ ...about, kind: 'expiring-link', expiresAt: share.expiresAt })
  if (teamLinkEnd && isEndingSoon(teamLinkEnd, now)) reasons.push({ ...about, kind: 'expiring-link', expiresAt: teamLinkEnd, isTeamLink: true })
  return reasons
}

/**
 * Returns the kept systems with work to settle, ordered by their most pressing reason. `teamLinkEndOf` gives the end date
 * of the team link a diagram came from, or null when it has none or the date is not known.
 */
export function attentionOf(
  diagrams: readonly StoredDiagram[],
  packsOf: (model: Model) => readonly PackManifest[],
  shareOfDiagram: (id: string) => Pick<ShareRecord, 'expiresAt'> | null,
  now: number,
  teamLinkEndOf: (id: string) => string | null = () => null,
): AttentionSystem[] {
  const systems = systemsOf(diagrams).flatMap(({ top, members }) => {
    // The top diagram's About default names the system's owner. A block can name its own owner.
    const owner = aboutValueOf(resolveAbout([], top.model.about, ''), 'owner')
    const reasons = members.flatMap((diagram) => diagramReasons(diagram, packsOf(diagram.model), shareOfDiagram(diagram.id), teamLinkEndOf(diagram.id), now))
    if (!owner && members.some(hasNodes)) reasons.push({ ...reference(top), kind: 'missing-owner' })
    reasons.sort((a, b) => displayOrder.indexOf(a.kind) - displayOrder.indexOf(b.kind))
    return reasons.length > 0 ? [{ id: top.id, name: top.name, owner, reasons }] : []
  })
  return systems.sort((a, b) => urgency(a.reasons[0]!.kind) - urgency(b.reasons[0]!.kind))
}

/** The newest copy on this device of the system behind a team link, and why that copy needs attention. */
export type LinkCopy = { systemId: string; version: number; reasons: string[] }

/** Returns the copy of each team link that is on this device, by the link's id. A copy that needs nothing has no reasons. */
export function linkCopiesOf(
  diagrams: readonly StoredDiagram[],
  systems: readonly AttentionSystem[],
  originOfDiagram: (id: string) => { share: string; version: number } | null,
): Map<string, LinkCopy> {
  const labelsOf = new Map(systems.map(({ id, reasons }) => [id, [...new Set(reasons.map(({ kind }) => ATTENTION_LABELS[kind]))]]))
  const copies = new Map<string, LinkCopy>()
  for (const { top, members } of systemsOf(diagrams)) {
    for (const { id } of members) {
      const origin = originOfDiagram(id)
      if (origin === null || (copies.get(origin.share)?.version ?? 0) >= origin.version) continue
      copies.set(origin.share, { systemId: top.id, version: origin.version, reasons: labelsOf.get(top.id) ?? [] })
    }
  }
  return copies
}
