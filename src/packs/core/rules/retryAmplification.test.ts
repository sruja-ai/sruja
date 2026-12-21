import { describe, expect, it } from 'vitest'
import { core } from '../../../packs/core/manifest.ts'
import { designNotesOf } from '../../../io/designNotes.ts'
import { parseModel } from '../../../model/validate.ts'
import { unansweredFindings } from '../../../rules/answered.ts'
import { mergeFindings, questionKey, runRules } from '../../../rules/engine.ts'
import { findingKey, originalReason } from '../../../rules/types.ts'
import type { Evidence, EvidenceRecord, ModelEdge, Props } from '../../../model/types.ts'
import { updateConnection } from '../../../model/ops.ts'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'

const rule = 'core-retry-amplification'
/** This rule alone, so a test of one walk is not also the cost of every other rule. */
const onlyThisRule = { ...core, rules: (core.rules ?? []).filter((one) => one.id === rule) }
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const asked = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.why])
const retried = (retries: number, extra = {}) => ({ retries, ...extra })

/** What is said of every line where the retries have stacked, after the words that count them. */
const WHY = 'A call that is retried, to a block that retries its own calls, multiplies on the way down: one request from the top can reach the bottom many times over, and all of it lands on whatever is struggling.'

describe(rule, () => {
  it('asks what happens when retries stack on retries along one path', () => {
    const findings = askedBy(rule, model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', retried(3)), edge('b', 'c', retried(3))]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question, f.suggestion])).toEqual([
      [
        'core-retry-amplification',
        'warn',
        'b->c',
        'What happens when retries stack on retries?',
        'Retry at one level only: let the caller at the top decide, and have the blocks below return at once.',
      ],
    ])
    expect(findings[0]?.why).toBe(`a retries b up to 3 times, and b retries c up to 3 times, so one call from a can reach c 16 times. ${WHY}`)
  })

  it('is quiet while the retries along a path multiply to no more than four', () => {
    const eachOnce = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', retried(1)), edge('b', 'c', retried(1))])
    const oneLine = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', retried(3))])
    const none = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b')])

    // Two lines tried twice each make four, which is not past four.
    expect(targets(eachOnce)).toEqual([])
    expect(targets(oneLine)).toEqual([])
    expect(targets(none)).toEqual([])
  })

  it('asks of one line on its own that is tried more than four times', () => {
    const own = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', retried(4))])

    expect(asked(own)).toEqual([['a->b', `a retries b up to 4 times, so one call from a can reach b 5 times. ${WHY}`]])
  })

  it('returns unverified, naming the path, when a retry count on it was inferred and nobody confirmed it', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', retried(3)), { ...edge('b', 'c', retried(3)), evidence: { retries: { origin: 'inferred', tool: 'outline import' } } }],
    ))

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ kind: 'invariant', outcome: 'unverified', targetId: 'b->c' })
    expect(findings[0]?.why).toContain('This rests on the retries on b to c, which nobody has confirmed.')
    // The tool is shown beside the value elsewhere; it is not part of this question.
    expect(findings[0]?.why).not.toContain('outline import')
  })

  it('stays unverified when the guess is above the line it asks about', () => {
    // The count that was guessed is the one arriving at b; the line it asks about was chosen.
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [{ ...edge('a', 'b', retried(3)), evidence: { retries: { origin: 'generated' } } }, edge('b', 'c', retried(1))],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the retries on a to b, which nobody has confirmed.')
  })

  it('proves the stacking once every count on the path is confirmed', () => {
    const confirmed = { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', retried(3)), { ...edge('b', 'c', retried(3)), evidence: { retries: confirmed } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'violated']])
    expect(findings[0]?.why).not.toContain('rests on')
  })

  // The count is proven only if each line on the path waits for an answer, and whether it does is read
  // from what the connection does. A guess of that is a doubt like a guessed retry count, on either hop.
  it('returns unverified, naming the waiting, when what a line on the path does was inferred and nobody confirmed it', () => {
    const path = (guessed: 'a->b' | 'b->c') =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [
          { ...edge('a', 'b', { interaction: 'call', retries: 3 }), ...(guessed === 'a->b' ? { evidence: { interaction: { origin: 'inferred', tool: 'outline import' } } } : {}) },
          { ...edge('b', 'c', { interaction: 'call', retries: 1 }), ...(guessed === 'b->c' ? { evidence: { interaction: { origin: 'inferred', tool: 'outline import' } } } : {}) },
        ],
      )

    expect(askedBy(rule, path('b->c')).map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'unverified']])
    expect(askedBy(rule, path('b->c'))[0]?.why).toContain('This rests on whether b waits for c, which nobody has confirmed.')
    // The first line's doubt rides down to the line that is asked about.
    expect(askedBy(rule, path('a->b')).map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'unverified']])
    expect(askedBy(rule, path('a->b'))[0]?.why).toContain('This rests on whether a waits for b, which nobody has confirmed.')
    // The tool is shown beside the value elsewhere; it is not part of this question.
    expect(askedBy(rule, path('a->b'))[0]?.why).not.toContain('outline import')
  })

  it('names the waiting and the retries when both were guessed on one line', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', retried(3)), { ...edge('b', 'c', { interaction: 'call', retries: 1 }), evidence: { interaction: { origin: 'inferred' }, retries: { origin: 'generated' } } }],
    ))

    expect(findings.map((f) => f.outcome)).toEqual(['unverified'])
    expect(findings[0]?.why).toContain('This rests on the retries on b to c, whether b waits for c, which nobody has confirmed.')
  })

  // A file written before what a connection does was recorded says only whether the caller waits, and
  // the waiting is read from that. Nothing says it was a guess, so the count is proven as it always was.
  it('reads the waiting of a line of an older file as chosen, and as a guess when its evidence says so', () => {
    const older = (evidence?: EvidenceRecord) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', { call: 'sync', retries: 3 }), { ...edge('b', 'c', { call: 'sync', retries: 1 }), ...(evidence === undefined ? {} : { evidence }) }],
      )

    expect(askedBy(rule, older()).map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'violated']])
    expect(askedBy(rule, older({ call: { origin: 'inferred', tool: 'outline import' } })).map((f) => f.outcome)).toEqual(['unverified'])
    expect(askedBy(rule, older({ call: { origin: 'inferred', tool: 'outline import' } }))[0]?.why).toContain('This rests on whether b waits for c, which nobody has confirmed.')
  })

  // The form writes what a connection does beside whether the caller waits, and leaves the evidence of
  // the older one as it was. The waiting is read from the one that says it: a guess left on the other
  // is not a doubt about what was chosen, and a guess on the one read is a doubt whatever the other says.
  it('reads the waiting from the property the connection is read by, and not from a guess left on the other', () => {
    const older = (props: Props, evidence: EvidenceRecord) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', { call: 'sync', retries: 3 }), { ...edge('b', 'c', { call: 'sync', retries: 1, ...props }), evidence }],
      )

    const guessed = older({}, { call: { origin: 'inferred', tool: 'outline import' } })
    expect(askedBy(rule, guessed).map((f) => f.outcome)).toEqual(['unverified'])

    const chosen = updateConnection(guessed, 'b->c', { interaction: 'call' })
    expect(chosen.edges[1]?.evidence).toEqual({ call: { origin: 'inferred', tool: 'outline import' } })
    expect(askedBy(rule, chosen).map((f) => f.outcome)).toEqual(['violated'])
    expect(askedBy(rule, chosen)[0]?.why).not.toContain('rests on')

    // The other way round: what the line does is the guess, and a confirmed older `call` beside it does not answer for it.
    const leftOver = { call: { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }, interaction: { origin: 'inferred' as const } }
    expect(askedBy(rule, older({ interaction: 'call' }, leftOver)).map((f) => f.outcome)).toEqual(['unverified'])
  })

  it('proves the stacking once what the line does is confirmed, under the same saved question key', () => {
    const ask = (evidence: EvidenceRecord) =>
      askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', retried(3)), { ...edge('b', 'c', { interaction: 'call', retries: 1 }), evidence }],
      ))[0]!

    const guessed = ask({ interaction: { origin: 'inferred', tool: 'outline import' } })
    const confirmed = ask({ interaction: { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } })

    expect([guessed.outcome, confirmed.outcome]).toEqual(['unverified', 'violated'])
    expect(confirmed.why).not.toContain('rests on')
    // The doubt is said in the reason alone, so a comment written before the confirmation still finds the question.
    expect(questionKey(mergeFindings([guessed])[0]!)).toBe(questionKey(mergeFindings([confirmed])[0]!))
  })

  // A line that does not wait ends the path, so nothing that retries beyond it is counted, whatever is
  // said of the evidence for what it does: no count passes through it to rest on the guess.
  it('is quiet behind a line said to send a message, whether or not what it does was a guess', () => {
    const sent = (evidence?: EvidenceRecord) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service')],
        [edge('a', 'b', retried(3)), { ...edge('b', 'c', { interaction: 'sends' }), ...(evidence === undefined ? {} : { evidence }) }, edge('c', 'd', retried(3))],
      )

    expect(targets(sent())).toEqual([])
    expect(targets(sent({ interaction: { origin: 'inferred' } }))).toEqual([])
  })

  // Where two retrying paths arrive at one block, the count that is proven is kept beside a larger one
  // that rests on a guess: a doubt must not hide a proof, whichever caller is walked first.
  describe('a proof beside a doubt at a join', () => {
    /** Two callers that retry reach `b`, and `b` retries `d` once; the guessed caller is walked first or second, and its guess is confirmed when `confirmed`. */
    const join = (walkedFirst: 'guessed' | 'chosen', guessed: number, chosen: number, confirmed = false) => {
      const guess: Evidence = confirmed ? { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } : { origin: 'inferred', tool: 'outline import' }
      const doubted: ModelEdge = { ...edge('g', 'b', retried(guessed)), evidence: { retries: guess } }
      const sure: ModelEdge = edge('c', 'b', retried(chosen))
      const [first, second] = walkedFirst === 'guessed' ? [doubted, sure] : [sure, doubted]
      return model([node(first.from, 'service'), node(second.from, 'service'), node('b', 'service'), node('d', 'service')], [first, second, edge('b', 'd', retried(1))])
    }
    const bothOrders = (guessed: number, chosen: number) => (['guessed', 'chosen'] as const).map((first) => askedBy(rule, join(first, guessed, chosen)))

    // Confirming the larger count changes which count the card shows — the largest one that is proven — but not
    // the question. Its saved key keeps the words of the largest count of all, whichever is proven, as it always
    // did: an answer written under the smaller proof still answers it, a note put on it is still read, and both
    // survive a save and a reload, in either order, in the short form and in the long one.
    it('keeps the saved question key on the largest count, whichever count is proven, so a confirmation does not reopen it', async () => {
      /** `a1`, `a2` and `a3` retry down to `b`, all on the agent's word until confirmed, beside `c`, which was chosen. */
      const longer = (confirmed: boolean) => {
        const guess: Evidence = confirmed ? { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } : { origin: 'inferred', tool: 'outline import' }
        return model(
          ['a1', 'a2', 'a3', 'c', 'b', 'd'].map((id) => node(id, 'service')),
          [
            { ...edge('a1', 'a2', retried(1)), evidence: { retries: guess } },
            { ...edge('a2', 'a3', retried(1)), evidence: { retries: guess } },
            { ...edge('a3', 'b', retried(1)), evidence: { retries: guess } },
            edge('c', 'b', retried(2)),
            edge('b', 'd', retried(1)),
          ],
        )
      }
      for (const [before, after, six, eight] of [
        [join('guessed', 3, 2), join('guessed', 3, 2, true), `c retries b up to 2 times, and b retries d up to 1 time, so one call from c can reach d 6 times. ${WHY}`, `g retries b up to 3 times, and b retries d up to 1 time, so one call from g can reach d 8 times. ${WHY}`],
        [join('chosen', 3, 2), join('chosen', 3, 2, true), `c retries b up to 2 times, and b retries d up to 1 time, so one call from c can reach d 6 times. ${WHY}`, `g retries b up to 3 times, and b retries d up to 1 time, so one call from g can reach d 8 times. ${WHY}`],
        // The larger count is past the short form: its words are saved the same way, and shown once it is proven.
        [longer(false), longer(true), `c retries b up to 2 times, and b retries d up to 1 time, so one call from c can reach d 6 times. ${WHY}`, 'With retries on 4 connections, one call from a1 can reach d 16 times. b retries d up to 1 time.'],
      ] as const) {
        // The question about the line below the join; the guessed lines into it are asked about on their own.
        const below = (m: ReturnType<typeof model>) => askedBy(rule, m).filter((f) => f.targetId === 'b->d')
        const shown = below(before)
        const key = questionKey(mergeFindings(shown)[0]!)
        expect(shown.map((f) => f.why)).toEqual([six])
        const proven = below(after)
        expect(proven.map((f) => [f.outcome, f.why])).toEqual([['violated', eight]])
        // The key is the largest count's before and after.
        expect(questionKey(mergeFindings(proven)[0]!)).toBe(key)

        // An answer and a note written under it still find the question after the confirmation.
        const kept = { ...after, comments: [{ id: 'c1', target: key, author: 'Ada', at: '2026-12-21T00:00:00Z', text: 'Known. Accepted for the launch.' }], dismissed: [findingKey(proven[0]!)], dismissalNotes: { [key]: 'Accepted for the launch.' } }
        expect(unansweredFindings(kept, below(kept))).toEqual([])
        expect(designNotesOf(kept, [core], 'Orders')).toContain('Why it was put aside: Accepted for the launch.')

        // Saved to a file and opened again, both still find it.
        const opened = await parseModel(JSON.parse(JSON.stringify(kept)), [core])
        expect(opened.ok).toBe(true)
        if (!opened.ok) continue
        expect(unansweredFindings(opened.model, below(opened.model))).toEqual([])
        expect(designNotesOf(opened.model, [core], 'Orders')).toContain('Why it was put aside: Accepted for the launch.')
      }
    })

    it('asks about the proven count where a larger one rests on a guess, in both orders', () => {
      // Six is proven: three tries from c and two from the line to d. Eight rests on the guessed retries.
      for (const findings of bothOrders(3, 2)) {
        expect(findings.map((f) => [f.targetId, f.outcome, f.why])).toEqual([['b->d', 'violated', `c retries b up to 2 times, and b retries d up to 1 time, so one call from c can reach d 6 times. ${WHY}`]])
      }
    })

    it('returns unverified where only the larger, guessed count is past four', () => {
      // Four is proven, which is not past four; eight rests on the guess.
      for (const findings of bothOrders(3, 1)) {
        expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->d', 'unverified']])
        expect(findings[0]?.why).toContain('This rests on the retries on g to b, which nobody has confirmed.')
        expect(findings[0]?.why).toContain('can reach d 8 times')
      }
    })

    it('takes the larger count when both paths are proven, and when both rest on a guess', () => {
      const proven = model([node('g', 'service'), node('c', 'service'), node('b', 'service'), node('d', 'service')], [edge('g', 'b', retried(3)), edge('c', 'b', retried(2)), edge('b', 'd', retried(1))])
      expect(asked(proven)).toEqual([['b->d', `g retries b up to 3 times, and b retries d up to 1 time, so one call from g can reach d 8 times. ${WHY}`]])

      const guessed = model([node('g', 'service'), node('c', 'service'), node('b', 'service'), node('d', 'service')], [
        { ...edge('g', 'b', retried(3)), evidence: { retries: { origin: 'inferred' } } },
        { ...edge('c', 'b', retried(2)), evidence: { retries: { origin: 'generated' } } },
        edge('b', 'd', retried(1)),
      ])
      expect(asked(guessed).map(([targetId, why]) => [targetId, why])).toEqual([['b->d', `g retries b up to 3 times, and b retries d up to 1 time, so one call from g can reach d 8 times. ${WHY} This rests on the retries on g to b, which nobody has confirmed.`]])
      expect(askedBy(rule, guessed).map((f) => f.outcome)).toEqual(['unverified'])
    })
  })

  it('reads a guess about the connection as a whole, as an agent proposal is marked', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', retried(3)), { ...edge('b', 'c', retried(3)), evidence: { '': { origin: 'generated', tool: 'agent proposal' } } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the connection from b to c, which nobody has confirmed.')
  })

  it('returns unverified on a long path too, and keeps its plain words as the key there', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service'), node('e', 'service')],
      [edge('a', 'b', retried(3)), edge('b', 'c', retried(3)), edge('c', 'd', retried(3)), { ...edge('d', 'e', retried(3)), evidence: { retries: { origin: 'generated' } } }],
    ))

    // Four retried connections: the lines before the last are asked in the short form and stay
    // violated, the last is past the short form and is unverified by the guess on it.
    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([
      ['b->c', 'violated'],
      ['c->d', 'violated'],
      ['d->e', 'unverified'],
    ])
    const last = findings.find((f) => f.targetId === 'd->e')
    expect(last?.outcome).toBe('unverified')
    expect(last?.why).toContain('This rests on the retries on d to e, which nobody has confirmed.')
    expect(last?.[originalReason]).toBeDefined()
  })

  it('carries a proposed bridge forward without counting it as a retry', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service')],
      [
        edge('a', 'b', retried(3)),
        { ...edge('b', 'c', retried(0)), evidence: { '': { origin: 'generated', tool: 'agent proposal' } } },
        edge('c', 'd', retried(1)),
      ],
    ))

    // Four tries arrive at c through the proposed bridge and the line below doubles them: the count
    // rests on the bridge, whose true retries are still open, so it is unverified and names it.
    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['c->d', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the connection from b to c, which nobody has confirmed.')
  })

  it('keeps the saved question key of the line below across a bridge being proposed and confirmed', () => {
    const keyOf = (evidence?: EvidenceRecord) => {
      const [finding] = askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service')],
        [
          edge('a', 'b', retried(3)),
          { ...edge('b', 'c', retried(0)), ...(evidence === undefined ? {} : { evidence }) },
          edge('c', 'd', retried(1)),
        ],
      ))
      return questionKey(mergeFindings([finding!])[0]!)
    }

    // The bridge is named in the doubt sentence, not in the plain words, so the key is the bridge's
    // own, the confirmed one's and the unmarked one's alike.
    const proposed = keyOf({ '': { origin: 'generated', tool: 'agent proposal' } })
    expect(proposed).toBe(keyOf({ '': { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }))
    expect(proposed).toBe(keyOf(undefined))
  })

  it('keeps the saved question key across confirmation', () => {
    const keyOf = (evidence: EvidenceRecord) => {
      const [finding] = askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', retried(3)), { ...edge('b', 'c', retried(3)), evidence }],
      ))
      return questionKey(mergeFindings([finding!])[0]!)
    }

    expect(keyOf({ retries: { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ retries: { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
    // A proposal is confirmed as a whole, and the key holds there too.
    expect(keyOf({ '': { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ '': { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
  })

  // The plan asks for this: a circuit breaker and a line safe to repeat each stop a different question, not this one.
  it('asks even where a circuit breaker is set and every line is said to be safe to repeat', () => {
    const safe = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', retried(3, { circuitBreaker: true, idempotent: true })), edge('b', 'c', retried(3, { circuitBreaker: true, idempotent: true }))])

    expect(targets(safe)).toEqual(['b->c'])
  })

  it('counts a read along the path, and not a message or a take', () => {
    const byQueue = model([node('a', 'service'), node('q', 'queue'), node('b', 'service'), node('c', 'service')], [edge('a', 'q', retried(3, { interaction: 'sends' })), edge('q', 'b', { interaction: 'takes' }), edge('b', 'c', retried(3))])
    const byRead = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', retried(3, { interaction: 'reads' })), edge('b', 'c', retried(3))])

    // Through a queue the retries on the far side do not reach the near one: four, which is not past four.
    expect(targets(byQueue)).toEqual([])
    expect(targets(byRead)).toEqual(['b->c'])
  })

  // The line that takes the product past four is asked about. A line below it that retries nothing of its own is not.
  it('asks of each line that retries below where the product has gone over, and of no line that retries nothing', () => {
    const tree = model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service'), node('e', 'service'), node('f', 'service')],
      [edge('a', 'b', retried(3)), edge('b', 'c', retried(3)), edge('b', 'd'), edge('c', 'e'), edge('b', 'f', retried(1))],
    )

    expect(asked(tree)).toEqual([
      ['b->c', `a retries b up to 3 times, and b retries c up to 3 times, so one call from a can reach c 16 times. ${WHY}`],
      ['b->f', `a retries b up to 3 times, and b retries f up to 1 time, so one call from a can reach f 8 times. ${WHY}`],
    ])
  })

  it('takes, for each line, the path that multiplies most', () => {
    const callers = model([node('x', 'service'), node('y', 'service'), node('b', 'service'), node('c', 'service')], [edge('y', 'b', retried(1)), edge('x', 'b', retried(3)), edge('b', 'c', retried(3))])

    expect(asked(callers)).toEqual([['b->c', `x retries b up to 3 times, and b retries c up to 3 times, so one call from x can reach c 16 times. ${WHY}`]])
  })

  // The question about calls going round in a circle is asked there. Here no retries are counted round it.
  it('comes to an end on a circle of calls, and counts no retries round it', () => {
    const round = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', retried(3)), edge('b', 'c', retried(3)), edge('c', 'a', retried(3))])

    expect(targets(round)).toEqual(['b->c'])
  })

  it('summarizes the fourth retrying connection and skips calls without retries', () => {
    const chain = model(
      ['a', 'b', 'c', 'd', 'e', 'f'].map(id => node(id, 'service')),
      [edge('a', 'b', retried(1)), edge('b', 'c'), edge('c', 'd', retried(1)), edge('d', 'e', retried(1)), edge('e', 'f', retried(2))],
    )

    expect(asked(chain)).toEqual([
      ['d->e', `a retries b up to 1 time, c retries d up to 1 time, and d retries e up to 1 time, so one call from a can reach e 8 times. ${WHY}`],
      ['e->f', 'With retries on 4 connections, one call from a can reach f 24 times. e retries f up to 2 times.'],
    ])
  })

  it('keeps saved answers attached only to their original retry evidence', () => {
    const chain = (x: number, y: number) => model(
      ['a', 'b', 'c', 'd', 'e'].map(id => node(id, 'service')),
      [edge('a', 'b', retried(x)), edge('b', 'c', retried(y)), edge('c', 'd', retried(1)), edge('d', 'e', retried(1))],
    )
    const original = chain(1, 2)
    const last = runRules(original, [onlyThisRule]).at(-1)!
    const changed = runRules(chain(2, 1), [onlyThisRule]).at(-1)!
    const reason = `a retries b up to 1 time, b retries c up to 2 times, c retries d up to 1 time, and d retries e up to 1 time, so one call from a can reach e 24 times. ${WHY}`
    const target = `${core.id}:${rule}:warn:${reason}:${last.suggestion}`
    const comments = [{ target, id: 'note', text: 'Reviewed', author: 'Reviewer', at: '2026-12-19T00:00:00Z' }]
    expect(questionKey(mergeFindings([last])[0]!)).toBe(target)
    expect(unansweredFindings({ ...original, comments }, [last])).toHaveLength(0)
    expect(changed.why).toBe(last.why)
    expect(mergeFindings([last, changed])).toHaveLength(2)
    expect(unansweredFindings({ ...chain(2, 1), comments }, [changed])).toHaveLength(1)
    expect(JSON.stringify(last)).not.toContain(reason)
  })

  it('keeps the explanation readable when the product overflows', () => {
    const ids = Array.from({ length: 1025 }, (_, index) => `s${index}`)
    const chain = model(ids.map(id => node(id, 'service')), ids.slice(1).map((id, i) => edge(ids[i]!, id, retried(1))))
    const findings = runRules(chain, [onlyThisRule])
    expect(findings).toHaveLength(1022)
    expect(findings.at(-1)?.why).toBe(
      'With retries on 1024 connections, one call from s0 can reach s1024 over 9 quadrillion times. s1023 retries s1024 up to 1 time.',
    )
  })

  it('comes to an end on a long path of retries', () => {
    const size = 200
    const line = Array.from({ length: size }, (_, i) => `s${i}`)
    const long = model(line.map((id) => node(id, 'service')), line.slice(0, -1).map((id, i) => edge(id, line[i + 1]!, retried(1))))

    // Each line tries twice: the third is the first past four, at eight.
    expect(askedBy(rule, long).map((f) => f.targetId).slice(0, 3)).toEqual(['s2->s3', 's3->s4', 's4->s5'])
    expect(askedBy(rule, long)).toHaveLength(size - 3)
  })

  it('walks a chain of fifty thousand calls without running out of stack', () => {
    const size = 50000
    const line = Array.from({ length: size }, (_, i) => `s${i}`)
    const long = model(line.map((id) => node(id, 'service')), line.slice(0, -1).map((id, i) => edge(id, line[i + 1]!)))

    // Nothing retries, so nothing is asked: the walk itself is what a chain this long would break.
    expect(runRules(long, [onlyThisRule])).toEqual([])
  })

  // A doubt is carried, not copied. Each arrival keeps the doubts of the one before it and adds its own
  // in front, so a long line of marked bridges costs the walk little more than an unmarked line: copying
  // the list at every line made it grow with the square of the length, for a path that asks nothing.
  it('walks a long line of marked bridges in little more time than an unmarked one', () => {
    const size = 16000
    const walk = (marked: boolean) => {
      const line = Array.from({ length: size + 2 }, (_, i) => `s${i}`)
      const proposed = { origin: 'generated', tool: 'agent proposal' } as const
      const chain = model(
        line.map((id) => node(id, 'service')),
        line.slice(0, -1).map((id, i) => (i === 0 ? edge(id, line[i + 1]!, retried(3)) : marked ? { ...edge(id, line[i + 1]!), evidence: { '': proposed } } : edge(id, line[i + 1]!))),
      )
      const start = performance.now()
      expect(runRules(chain, [onlyThisRule])).toEqual([])
      return performance.now() - start
    }
    // Each is walked once before it is measured, so the first walk's warm-up is not counted against it.
    walk(true)
    walk(false)

    // Copying took about thirty times the unmarked walk at this length; carrying takes about the same.
    // The bound sits well above that and well below the copies, so a busy machine moves both together.
    expect(walk(true)).toBeLessThan(walk(false) * 8 + 25)
  })

  it('goes on asking of the same line, so that one put aside stays put aside', () => {
    const path = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', retried(3)), edge('b', 'c', retried(3))])

    expect(targets({ ...path, dismissed: [`${rule}:b->c`] })).toEqual([])
  })

  it('asks about the call of the trap drawing where the retries have stacked', async () => {
    expect(asked(await openedTrap())).toEqual([['e4', `Service A retries Service B up to 3 times, and Service B retries Service C up to 3 times, so one call from Service A can reach Service C 16 times. ${WHY}`]])
  })
})
