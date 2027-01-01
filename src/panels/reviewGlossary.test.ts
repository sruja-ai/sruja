import { describe, expect, it } from 'vitest'
import { noTimeout } from '../packs/core/rules/noTimeout.ts'
import { statefulService } from '../packs/core/rules/statefulService.ts'
import { reviewTermsIn } from './reviewGlossary.ts'

const termNames = (text: string) => reviewTermsIn(text).map(({ term }) => term)

describe('reviewTermsIn', () => {
  it('explains the words new readers stumbled on in the built-in questions', () => {
    expect(termNames(`${noTimeout.question} ${noTimeout.why}`)).toEqual(expect.arrayContaining(['Downstream', 'Timeout']))
    expect(termNames(statefulService.question)).toEqual(['Instance'])
  })

  it('lists each word once, in the order it is read', () => {
    expect(termNames('A timeout on this instance. Other instances have a timeout.')).toEqual(['Timeout', 'Instance'])
  })

  it('leaves everyday uses and plain text alone', () => {
    expect(termNames('For instance, in the event of a fire, who owns the primary key?')).toEqual([])
  })
})
