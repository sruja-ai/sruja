import { questionData, blockingData } from '../../src/io/reviewQuestions.ts'
import { isPolicyPack } from '../../src/model/appliedPolicies.ts'
import { packVersionMismatches } from './packs.ts'
import type { PackVersionMismatch } from './packs.ts'
import type { PolicyRecordsData } from './policyRecordsData.ts'
import type { Review } from './review.ts'

export { questionData, blockingData }

/** The packs that ran, as data. A policy of the diagram has its name too, and any pack the questions it turns off. */
export function packsData(packs: Review['packs']): Record<string, unknown>[] {
  return packs.map((pack) => ({ id: pack.id, version: pack.version, ...(isPolicyPack(pack) ? { name: pack.name } : {}), ...(pack.turnsOff === undefined || pack.turnsOff.length === 0 ? {} : { turnsOff: pack.turnsOff }) }))
}

/** The pack version mismatches of a review under `packWarnings`, or no field when every version matches. */
export function packWarningsData(review: Pick<Review, 'model' | 'packs'>): { packWarnings?: PackVersionMismatch[] } {
  const packWarnings = packVersionMismatches(review)
  return packWarnings.length === 0 ? {} : { packWarnings }
}

/** The pack version mismatches of one side of a diff, each with the name of its diagram when it has one. No field when every version matches. */
export function diffPackWarningsData(reviews: readonly Review[]): { packWarnings?: (PackVersionMismatch & { diagram?: string })[] } {
  const packWarnings = reviews.flatMap((review) =>
    packVersionMismatches(review).map((mismatch) => ({ ...(review.name === undefined ? {} : { diagram: review.name }), ...mismatch })))
  return packWarnings.length === 0 ? {} : { packWarnings }
}

/** A review as data: the file and its revision, the packs that ran, any pack version mismatches, and the questions with their classification. With `records`, also how its policy checks stand. */
export function reviewData(review: Review, records?: PolicyRecordsData): Record<string, unknown> {
  return {
    file: review.file.path,
    ...(review.name === undefined ? {} : { name: review.name }),
    ...(review.diagramId === undefined ? {} : { diagram: review.diagramId }),
    revision: review.file.revision,
    packs: packsData(review.packs),
    ...packWarningsData(review),
    questions: review.questions.map(questionData),
    blocking: blockingData(review.blocking),
    // Said only when there is one, so a review without bound decisions reads as it always did.
    ...(review.unresolved.length === 0 ? {} : { unresolved: review.unresolved }),
    ...(review.decisionChecks === undefined ? {} : { decisionChecks: review.decisionChecks }),
    ...(records && { policyRecords: records }),
  }
}
