import { questionData, blockingData } from '../../src/io/reviewQuestions.ts'
import { isPolicyPack } from '../../src/model/appliedPolicies.ts'
import type { PolicyRecordsData } from './policyRecordsData.ts'
import type { Review } from './review.ts'

export { questionData, blockingData }

/** The packs that ran, as data. A policy of the diagram has its name too, and any pack the questions it turns off. */
export function packsData(packs: Review['packs']): Record<string, unknown>[] {
  return packs.map((pack) => ({ id: pack.id, version: pack.version, ...(isPolicyPack(pack) ? { name: pack.name } : {}), ...(pack.turnsOff === undefined || pack.turnsOff.length === 0 ? {} : { turnsOff: pack.turnsOff }) }))
}

/** A review as data: the file and its revision, the packs that ran, and the questions with their classification. With `records`, also how its policy checks stand. */
export function reviewData(review: Review, records?: PolicyRecordsData): Record<string, unknown> {
  return {
    file: review.file.path,
    ...(review.name === undefined ? {} : { name: review.name }),
    revision: review.file.revision,
    packs: packsData(review.packs),
    questions: review.questions.map(questionData),
    blocking: blockingData(review.blocking),
    ...(records && { policyRecords: records }),
  }
}
