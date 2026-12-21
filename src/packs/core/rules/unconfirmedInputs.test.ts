import { describe, expect, it } from 'vitest'
import type { Evidence, EvidenceRecord, Props } from '../../../model/types.ts'
import { edge } from '../../../testing/fixtures.ts'
import { restingOn, waitingGuessedOn } from './unconfirmedInputs.ts'

const nameOf = (id: string) => id.toUpperCase()
const doubt = ['whether A waits for B']
const guessed: Evidence = { origin: 'inferred', tool: 'outline import' }
const confirmed: Evidence = { ...guessed, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }

describe('the doubt about whether a line waits', () => {
  // Whether a line waits is read from one property alone: what the connection does when it says one of the
  // known things, even that it is unspecified, and otherwise whether the caller waits, as a file written
  // before that was recorded says it. The form writes the one beside the other and leaves the evidence of
  // each as it was, so a guess is a doubt only on the property that is read.
  it('is a doubt only on the property the waiting is read from', () => {
    const asks = (props: Props, evidence: EvidenceRecord) => waitingGuessedOn({ ...edge('a', 'b', props), evidence }, nameOf)

    // What the connection does is said: the older guess beside it is not read, and a guess of it is.
    expect(asks({ interaction: 'call', call: 'sync' }, { call: guessed })).toEqual([])
    expect(asks({ interaction: 'reads', call: 'async' }, { call: guessed })).toEqual([])
    expect(asks({ interaction: 'unspecified', call: 'sync' }, { call: guessed })).toEqual([])
    expect(asks({ interaction: 'call', call: 'sync' }, { interaction: guessed })).toEqual(doubt)

    // Nothing says what it does: whether the caller waits is what is read, the other way round.
    expect(asks({ call: 'sync' }, { call: guessed })).toEqual(doubt)
    expect(asks({ call: 'sync' }, { interaction: guessed })).toEqual([])
    // A value this version does not know is passed over, and what is known is read.
    expect(asks({ interaction: 'teleports', call: 'sync' }, { call: guessed })).toEqual(doubt)
    expect(asks({ interaction: 'teleports', call: 'sync' }, { interaction: guessed })).toEqual([])

    // A guess nobody needs to confirm is no doubt, and nothing chosen is one either.
    expect(asks({ call: 'sync' }, { call: confirmed })).toEqual([])
    expect(asks({ interaction: 'call', call: 'sync' }, {})).toEqual([])
  })

  it('names what to confirm, as one sentence', () => {
    expect(restingOn(['the retries on a to b', 'whether a waits for b'])).toBe('This rests on the retries on a to b, whether a waits for b, which nobody has confirmed.')
  })
})
