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
  'unavailable-review': 'Comparison unavailable',
  'unreadable-review': 'Unreadable saved review',
  deployment: 'Deployment differences',
} as const

export type AttentionKind = keyof typeof ATTENTION_LABELS

type DiagramReference = { diagramId: string; diagramName: string }

export type AttentionReason = DiagramReference & (
  | { kind: 'expiring-link'; expiresAt: string }
  | { kind: 'overdue-review'; by: string; at: string }
  | { kind: 'changed-review' | 'deployment'; count: number }
  | { kind: Exclude<AttentionKind, 'expiring-link' | 'overdue-review' | 'changed-review' | 'deployment'> }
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
    case 'expiring-link': return `A link made in this browser ends on ${formatCheckedDate(reason.expiresAt, now)}.`
    case 'overdue-review': return `Review is overdue. The last was by ${reason.by} on ${formatCheckedDate(reason.at, now)}.`
    case 'changed-review': return `${reason.count} change${reason.count === 1 ? '' : 's'} since review`
    case 'missing-owner': return 'No owner is named for this system.'
    case 'never-reviewed': return 'Never reviewed'
    case 'unavailable-review': return 'Comparison unavailable. This diagram has no saved review to compare.'
    case 'unreadable-review': return 'Comparison unavailable because the saved review could not be read.'
    case 'deployment': return `${reason.count} unresolved deployment difference${reason.count === 1 ? '' : 's'}`
  }
}

const reference = (diagram: StoredDiagram): DiagramReference => ({ diagramId: diagram.id, diagramName: diagram.name })
const hasNodes = (diagram: StoredDiagram): boolean => diagram.model.nodes.length > 0

function diagramReasons(
  diagram: StoredDiagram,
  packs: readonly PackManifest[],
  share: Pick<ShareRecord, 'expiresAt'> | null,
  now: number,
): AttentionReason[] {
  const reasons: AttentionReason[] = []
  const about = reference(diagram)
  if (hasNodes(diagram)) {
    const fresh = freshnessOf(diagram.model, packs)
    if (fresh.reviewed === 'never') reasons.push({ ...about, kind: 'never-reviewed' })
    else if (isCheckedStale(fresh.reviewed, now)) reasons.push({ ...about, kind: 'overdue-review', ...fresh.reviewed })
    if (fresh.changedSince > 0) reasons.push({ ...about, kind: 'changed-review', count: fresh.changedSince })
    if (fresh.baselineUnreadable) reasons.push({ ...about, kind: 'unreadable-review' })
    else if (fresh.comparisonUnavailable) reasons.push({ ...about, kind: 'unavailable-review' })
    if (fresh.deployment && fresh.deployment.unresolved > 0) {
      reasons.push({ ...about, kind: 'deployment', count: fresh.deployment.unresolved })
    }
  }
  if (share) {
    const remaining = Date.parse(share.expiresAt) - now
    if (remaining > 0 && remaining <= LINK_NOTICE_MS) {
      reasons.push({ ...about, kind: 'expiring-link', expiresAt: share.expiresAt })
    }
  }
  return reasons
}

/** Returns the kept systems with work to settle, ordered by their most pressing reason. */
export function attentionOf(
  diagrams: readonly StoredDiagram[],
  packsOf: (model: Model) => readonly PackManifest[],
  shareOfDiagram: (id: string) => Pick<ShareRecord, 'expiresAt'> | null,
  now: number,
): AttentionSystem[] {
  const systems = systemsOf(diagrams).flatMap(({ top, members }) => {
    // The top diagram's About default names the system's owner. A block can name its own owner.
    const owner = aboutValueOf(resolveAbout([], top.model.about, ''), 'owner')
    const reasons = members.flatMap((diagram) => diagramReasons(diagram, packsOf(diagram.model), shareOfDiagram(diagram.id), now))
    if (!owner && members.some(hasNodes)) reasons.push({ ...reference(top), kind: 'missing-owner' })
    reasons.sort((a, b) => displayOrder.indexOf(a.kind) - displayOrder.indexOf(b.kind))
    return reasons.length > 0 ? [{ id: top.id, name: top.name, owner, reasons }] : []
  })
  return systems.sort((a, b) => urgency(a.reasons[0]!.kind) - urgency(b.reasons[0]!.kind))
}
