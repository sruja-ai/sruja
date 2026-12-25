import type { ShareRecord } from '../io/shareRecords.ts'
import { useDiagrams } from './diagrams.ts'

/** What a public link holds, set against the open diagram as it is now. */
export type PublicLinkCopy = 'without-evidence' | 'with-evidence' | 'out-of-date'

/**
 * Returns which copy of the open diagram the link holds, or 'out-of-date' when the diagram has changed since it was sent.
 * The record does not say whether evidence was included, so both copies are compared. This also works for older records.
 */
export function publicLinkCopyOf(record: Pick<ShareRecord, 'of'>): PublicLinkCopy {
  const { toShare } = useDiagrams.getState()
  if (record.of === toShare().of) return 'without-evidence'
  return record.of === toShare(true).of ? 'with-evidence' : 'out-of-date'
}
