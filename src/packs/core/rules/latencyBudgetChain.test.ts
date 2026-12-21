import { describe, expect, it } from 'vitest'
import { designNotesOf } from '../../../io/designNotes.ts'
import { core } from '../../../packs/core/manifest.ts'
import type { Evidence, EvidenceRecord, Props } from '../../../model/types.ts'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { parseModel } from '../../../model/validate.ts'
import { updateConnection } from '../../../model/ops.ts'
import { unansweredFindings } from '../../../rules/answered.ts'
import { mergeFindings, questionKey } from '../../../rules/engine.ts'
import { findingKey } from '../../../rules/types.ts'
import { latencyBudgetChain } from './latencyBudgetChain.ts'

const rule = 'core-latency-budget-chain'
const target = (ms: number) => ({ latencyTargetMs: ms })

describe(rule, () => {
  it('asks of a connection whose target is less than the calls behind it promise, and names the longest path', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'externalSystem')],
      [edge('a', 'b', target(800)), edge('b', 'c', target(500)), edge('b', 'd', target(300)), edge('c', 'd', target(400))],
    ))

    expect(findings.map((f) => [f.targetId, f.why])).toEqual([
      ['a->b', 'a is meant to answer in 800 ms, and the calls behind it, one after the other, promise 500, then 400: 900 ms.'],
    ])
  })

  it('is quiet where the promises behind fit inside the target', () => {
    expect(askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'externalSystem')],
      [edge('a', 'b', target(800)), edge('b', 'c', target(300))],
    ))).toEqual([])
  })

  it('adds only the targets that are given, and follows only a call that waits', () => {
    // The hop without a target ends the path: its cost is not guessed, and a message sent is not waited for.
    expect(askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'externalSystem')],
      [edge('a', 'b', target(800)), edge('b', 'c', target(500)), edge('c', 'd', { latencyTargetMs: 900, interaction: 'sends' })],
    ))).toEqual([])
  })

  it('returns unverified, naming the promise, when a target behind was generated and nobody confirmed it', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence: { latencyTargetMs: { origin: 'generated', tool: 'agent proposal' } } }],
    ))

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ kind: 'invariant', outcome: 'unverified', targetId: 'a->b' })
    expect(findings[0]?.why).toContain('This rests on the promise on b to c, which nobody has confirmed.')
    // The tool is shown beside the value elsewhere; it is not part of this question.
    expect(findings[0]?.why).not.toContain('agent proposal')
  })

  it('proves the broken chain once the promise behind is confirmed', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence: { latencyTargetMs: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'violated']])
    expect(findings[0]?.why).not.toContain('rests on')
  })

  // Only a call that waits is followed, and whether it does is read from what the connection does: a
  // guess of that leaves the sum unverified, on the line it asks about as on the one behind it.
  it('returns unverified, naming the waiting, when what a line on the path does was inferred and nobody confirmed it', () => {
    const chain = (guessed: 'a->b' | 'b->c') =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [
          { ...edge('a', 'b', { ...target(100), interaction: 'call' }), ...(guessed === 'a->b' ? { evidence: { interaction: { origin: 'inferred', tool: 'outline import' } } } : {}) },
          { ...edge('b', 'c', { ...target(120), interaction: 'call' }), ...(guessed === 'b->c' ? { evidence: { interaction: { origin: 'inferred', tool: 'outline import' } } } : {}) },
        ],
      )

    for (const line of ['a->b', 'b->c'] as const) {
      const findings = askedBy(rule, chain(line))
      expect(findings.map((f) => [f.targetId, f.outcome]), line).toEqual([['a->b', 'unverified']])
      expect(findings[0]?.why, line).toContain(`This rests on whether ${line === 'a->b' ? 'a waits for b' : 'b waits for c'}, which nobody has confirmed.`)
      expect(findings[0]?.why, line).not.toContain('outline import')
    }
  })

  it('proves the broken chain once what the line does is confirmed, under the same saved question key', () => {
    const ask = (evidence: EvidenceRecord) =>
      askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', { ...target(100), interaction: 'call' }), { ...edge('b', 'c', { ...target(120), interaction: 'call' }), evidence }],
      ))[0]!

    const guessed = ask({ interaction: { origin: 'generated', tool: 'agent proposal' } })
    const confirmed = ask({ interaction: { origin: 'generated', tool: 'agent proposal', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } })

    expect([guessed.outcome, confirmed.outcome]).toEqual(['unverified', 'violated'])
    expect(confirmed.why).not.toContain('rests on')
    expect(questionKey(mergeFindings([guessed])[0]!)).toBe(questionKey(mergeFindings([confirmed])[0]!))
  })

  it('follows only a call that waits, whatever is said of the evidence for what a line does', () => {
    // A message sent is not waited for, so the promise behind it is not added, guessed or confirmed or not.
    const sent = (evidence?: EvidenceRecord) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'externalSystem')],
        [edge('a', 'b', { ...target(100), interaction: 'call' }), { ...edge('b', 'c', { ...target(900), interaction: 'sends' }), ...(evidence === undefined ? {} : { evidence }) }],
      )

    expect(askedBy(rule, sent({ interaction: { origin: 'inferred' } }))).toEqual([])
    expect(askedBy(rule, sent({ interaction: { origin: 'inferred', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }))).toEqual([])
  })

  // Whether a line waits is read from one property alone: what the connection does when it says one
  // of the known things, and otherwise, in a file written before that was recorded, whether the caller
  // waits. The form writes the one beside the other and leaves the evidence of the other as it was, so
  // a guess left there is not a doubt about what was chosen.
  it('reads the waiting from the property the connection is read by, and not from a guess left on the other', () => {
    const outcomes = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.outcome])
    const older = (props: Props, evidence: EvidenceRecord) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', { ...target(100), call: 'sync' }), { ...edge('b', 'c', { ...target(120), call: 'sync', ...props }), evidence }],
      )

    // Nothing says what the line does, so whether the caller waits is what is read: a guess of it is a doubt.
    const guessed = older({}, { call: { origin: 'inferred', tool: 'outline import' } })
    expect(outcomes(guessed)).toEqual([['a->b', 'unverified']])
    expect(askedBy(rule, guessed)[0]?.why).toContain('This rests on whether b waits for c, which nobody has confirmed.')

    // A person then says what the line does: that it calls and waits. The older guess is left beside it and is no longer read.
    const chosen = updateConnection(guessed, 'b->c', { interaction: 'call' })
    expect(chosen.edges[1]?.evidence).toEqual({ call: { origin: 'inferred', tool: 'outline import' } })
    expect(outcomes(chosen)).toEqual([['a->b', 'violated']])
    expect(askedBy(rule, chosen)[0]?.why).not.toContain('rests on')

    // The other way round: what the line does is the guess, and a confirmed older `call` beside it does not answer for it.
    const leftOver = { call: { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }, interaction: { origin: 'inferred' as const } }
    expect(outcomes(older({ interaction: 'call' }, leftOver))).toEqual([['a->b', 'unverified']])
  })

  // A proof is not lost beside a doubt. Of the paths behind a call that break its budget, the longest
  // one that is proven is the one asked about, whichever order the drawing lists them in; the longest
  // of all stands only when every path that breaks it rests on a guess.
  describe('a proof beside a doubt', () => {
    const generated = { origin: 'generated', tool: 'agent proposal' } as const
    /** `a` answers in `budget` ms; two calls leave `b`, the first-read one of `behind` first. A guessed promise is confirmed when `confirmed`. */
    const branches = (budget: number, behind: [{ ms: number; guessed: boolean }, { ms: number; guessed: boolean }], confirmed = false) => {
      const guess: Evidence = confirmed ? { origin: 'generated', tool: 'agent proposal', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } : generated
      return model(
        [node('a', 'service'), node('b', 'service'), node('first', 'service'), node('second', 'service')],
        [
          edge('a', 'b', target(budget)),
          { ...edge('b', 'first', target(behind[0]!.ms)), ...(behind[0]!.guessed ? { evidence: { latencyTargetMs: guess } } : {}) },
          { ...edge('b', 'second', target(behind[1]!.ms)), ...(behind[1]!.guessed ? { evidence: { latencyTargetMs: guess } } : {}) },
        ],
      )
    }
    const outcomes = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.outcome])

    it('asks about the confirmed one of two equal branches that break the budget, whichever is read first', () => {
      for (const behind of [[{ ms: 500, guessed: true }, { ms: 500, guessed: false }], [{ ms: 500, guessed: false }, { ms: 500, guessed: true }]] as const) {
        const findings = askedBy(rule, branches(300, [...behind]))
        expect(findings.map((f) => [f.targetId, f.outcome]), JSON.stringify(behind)).toEqual([['a->b', 'violated']])
        expect(findings[0]?.why).not.toContain('rests on')
      }
      // The words name the branch that proves it: the second-read one when the first is the guess.
      expect(askedBy(rule, branches(300, [{ ms: 500, guessed: true }, { ms: 500, guessed: false }]))[0]?.why).toBe(
        'a is meant to answer in 300 ms, and the calls behind it, one after the other, promise 500: 500 ms.',
      )
    })

    it('asks about a proven overrun that a longer guess would have hidden, whichever is read first', () => {
      for (const behind of [[{ ms: 150, guessed: true }, { ms: 120, guessed: false }], [{ ms: 120, guessed: false }, { ms: 150, guessed: true }]] as const) {
        expect(outcomes(branches(100, [...behind])), JSON.stringify(behind)).toEqual([['a->b', 'violated']])
      }
    })

    it('follows a proven path past a branch that rests on a guess, to its own end', () => {
      // The guessed branch promises most on its own; the proven one is longer once its own call is added.
      const findings = askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service'), node('e', 'externalSystem')],
        [edge('a', 'b', target(100)), { ...edge('b', 'c', target(500)), evidence: { latencyTargetMs: generated } }, edge('b', 'd', target(120)), edge('d', 'e', target(50))],
      ))

      expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'violated']])
      expect(findings[0]?.why).toBe('a is meant to answer in 100 ms, and the calls behind it, one after the other, promise 120, then 50: 170 ms.')
    })

    it('returns unverified when only a path that rests on a guess breaks the budget', () => {
      const findings = askedBy(rule, branches(300, [{ ms: 120, guessed: false }, { ms: 500, guessed: true }]))

      expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'unverified']])
      expect(findings[0]?.why).toContain('This rests on the promise on b to second, which nobody has confirmed.')
    })

    it('keeps to the longest path when every path that breaks the budget rests on a guess, as when none does', () => {
      const guessed = askedBy(rule, branches(300, [{ ms: 400, guessed: true }, { ms: 500, guessed: true }]))
      expect(guessed.map((f) => [f.outcome, f.why])).toEqual([['unverified', 'a is meant to answer in 300 ms, and the calls behind it, one after the other, promise 500: 500 ms. This rests on the promise on b to second, which nobody has confirmed.']])
      expect(outcomes(branches(300, [{ ms: 400, guessed: false }, { ms: 500, guessed: false }]))).toEqual([['a->b', 'violated']])
    })

    // Confirming the longer path changes which path the card shows — the longest one that is proven — but not
    // the question. Its saved key keeps the words of the longest path of all, whichever is proven, as it always
    // did: an answer written under the shorter proof still answers it, a note put on it is still read, and both
    // survive a save and a reload, in either order.
    it('keeps the saved question key on the longest path, whichever path is proven, so a confirmation does not reopen it', async () => {
      for (const behind of [[{ ms: 150, guessed: true }, { ms: 120, guessed: false }], [{ ms: 120, guessed: false }, { ms: 150, guessed: true }]] as const) {
        const said = JSON.stringify(behind)
        const before = branches(100, [...behind])
        const after = branches(100, [...behind], true)
        const shown = askedBy(rule, before)
        const key = questionKey(mergeFindings(shown)[0]!)

        // The card says the proven path, and the longer one once it is confirmed too.
        expect(shown[0]?.why, said).toBe('a is meant to answer in 100 ms, and the calls behind it, one after the other, promise 120: 120 ms.')
        const proven = askedBy(rule, after)
        expect(proven.map((f) => [f.outcome, f.why]), said).toEqual([['violated', 'a is meant to answer in 100 ms, and the calls behind it, one after the other, promise 150: 150 ms.']])
        // The key is the longest path's before and after, and the same as in a drawing where nothing was guessed.
        const chosen = askedBy(rule, branches(100, [{ ms: behind[0]!.ms, guessed: false }, { ms: behind[1]!.ms, guessed: false }]))
        expect([questionKey(mergeFindings(proven)[0]!), questionKey(mergeFindings(chosen)[0]!)], said).toEqual([key, key])

        // An answer and a note written under it still find the question after the confirmation.
        const kept = {
          ...after,
          comments: [{ id: 'c1', target: key, author: 'Ada', at: '2026-12-21T00:00:00Z', text: 'Known. Accepted for the launch.' }],
          dismissed: [findingKey(proven[0]!)],
          dismissalNotes: { [key]: 'Accepted for the launch.' },
        }
        expect(unansweredFindings(kept, askedBy(rule, kept)), said).toEqual([])
        expect(designNotesOf(kept, [core], 'Orders'), said).toContain('Why it was put aside: Accepted for the launch.')

        // Saved to a file and opened again, both still find it.
        const opened = await parseModel(JSON.parse(JSON.stringify(kept)), [core])
        expect(opened.ok, said).toBe(true)
        if (!opened.ok) continue
        expect(unansweredFindings(opened.model, askedBy(rule, opened.model)), said).toEqual([])
        expect(designNotesOf(opened.model, [core], 'Orders'), said).toContain('Why it was put aside: Accepted for the launch.')
      }
    })
  })

  it('returns unverified when the target on the line it asks about is the guess', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [{ ...edge('a', 'b', target(300)), evidence: { latencyTargetMs: { origin: 'generated' } } }, edge('b', 'c', target(500))],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the promise on a to b, which nobody has confirmed.')
  })

  it('reads a guess about the connection as a whole, as an agent proposal is marked', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence: { '': { origin: 'generated', tool: 'agent proposal' } } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['a->b', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the connection from b to c, which nobody has confirmed.')
  })

  it('keeps the saved question key across confirmation', () => {
    const keyOf = (evidence: EvidenceRecord) => {
      const [finding] = askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', target(300)), { ...edge('b', 'c', target(500)), evidence }],
      ))
      return questionKey(mergeFindings([finding!])[0]!)
    }

    expect(keyOf({ latencyTargetMs: { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ latencyTargetMs: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
    // A proposal is confirmed as a whole, and the key holds there too.
    expect(keyOf({ '': { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ '': { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
  })
})

describe('the words the question is asked in', () => {
  it('are short and direct, and keep what is asked', () => {
    expect(latencyBudgetChain.question).toBe('What happens if every call behind this takes as long as it promises?')
  })
})
