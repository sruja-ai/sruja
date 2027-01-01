import { describe, expect, it } from 'vitest'
import type { EvidenceRecord, ModelEdge, Props } from '../../../model/types.ts'
import { updateConnection } from '../../../model/ops.ts'
import { askedBy, edge, model, node, openedTrap } from '../../../testing/fixtures.ts'
import { originalReason, originalSuggestion } from '../../../rules/types.ts'
import { mergeFindings, questionKey } from '../../../rules/engine.ts'

const rule = 'core-timeout-budget'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const asked = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.why])

/** What is said of every call that outlasts its caller, after the words that give the two times. */
const WHY = 'The caller gives up first, and every attempt after that is work nobody is waiting for.'
const SUGGESTED = 'Give this call a timeout that leaves room for its retries within what the caller waits, or have the caller wait longer.'

describe(rule, () => {
  it('asks what happens when a call, with its retries, can take longer than its caller waits', () => {
    const findings = askedBy(rule, model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 100 }), edge('b', 'c', { timeoutMs: 60000, retries: 3 })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question, f.suggestion])).toEqual([
      [
        'core-timeout-budget',
        'warn',
        'b->c',
        'What happens if this call takes longer than its caller waits?',
        SUGGESTED,
      ],
    ])
    expect(findings[0]?.why).toBe(`With its 3 retries, this call can take up to 4 min, and a waits only 100 ms for b. ${WHY}`)
  })

  it('is quiet when the call fits within what the caller waits', () => {
    const fits = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 500 }), edge('b', 'c', { timeoutMs: 100, retries: 3 })])

    // 100 ms four times is 400, under 500.
    expect(targets(fits)).toEqual([])
  })

  it('counts the retries, and asks only once they take the call past what the caller waits', () => {
    const equal = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 500 }), edge('b', 'c', { timeoutMs: 100, retries: 4 })])
    const over = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 500 }), edge('b', 'c', { timeoutMs: 100, retries: 5 })])

    // 100 ms five times is 500, which is not past 500. Six times is.
    expect(targets(equal)).toEqual([])
    expect(asked(over)).toEqual([['b->c', `With its 5 retries, this call can take up to 600 ms, and a waits only 500 ms for b. ${WHY}`]])
  })

  it('is quiet when either timeout is empty, since neither time has been chosen', () => {
    const incoming = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b'), edge('b', 'c', { timeoutMs: 60000 })])
    const outgoing = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 100 }), edge('b', 'c')])

    expect(targets(incoming)).toEqual([])
    expect(targets(outgoing)).toEqual([])
  })

  // No timeout at all is asked about by the question on hanging.
  it('is quiet when either timeout is 0', () => {
    const incoming = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 0 }), edge('b', 'c', { timeoutMs: 60000 })])
    const outgoing = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 100 }), edge('b', 'c', { timeoutMs: 0 })])

    expect(targets(incoming)).toEqual([])
    expect(targets(outgoing)).toEqual([])
  })

  it('asks of each call that outlasts what several callers wait, when they all wait the same', () => {
    const callers = model(
      [node('one', 'service'), node('two', 'service'), node('b', 'service'), node('c', 'service'), node('d', 'service')],
      [edge('one', 'b', { timeoutMs: 100 }), edge('two', 'b', { timeoutMs: 100 }), edge('b', 'c', { timeoutMs: 1000 }), edge('b', 'd', { timeoutMs: 400 })],
    )

    expect(asked(callers)).toEqual([
      ['b->c', `This call can take up to 1 s, and no caller of b waits more than 100 ms for it. ${WHY}`],
      ['b->d', `This call can take up to 400 ms, and no caller of b waits more than 100 ms for it. ${WHY}`],
    ])
  })

  it('asks of a call that outlasts every caller, though one waits longer than the rest', () => {
    const findings = askedBy(
      rule,
      model([node('patient', 'service'), node('hasty', 'service'), node('b', 'service'), node('c', 'service')], [
        edge('patient', 'b', { timeoutMs: 5000 }),
        edge('hasty', 'b', { timeoutMs: 100 }),
        edge('b', 'c', { timeoutMs: 10000 }),
      ]),
    )

    expect(findings.map((f) => [f.severity, f.targetId, f.why, f.suggestion])).toEqual([
      ['warn', 'b->c', `This call can take up to 10 s, and no caller of b waits more than 5 s for it. ${WHY}`, SUGGESTED],
    ])
  })

  // Found in three of the twenty drawings: a block asked about a call that only its least patient caller never makes.
  it('asks gently of a call that outlasts only the least patient of several callers, and says what the drawing does not', () => {
    const findings = askedBy(
      rule,
      model([node('patient', 'service'), node('hasty', 'service'), node('b', 'service'), node('c', 'service')], [
        edge('patient', 'b', { timeoutMs: 5000 }),
        edge('hasty', 'b', { timeoutMs: 100 }),
        edge('b', 'c', { timeoutMs: 1000 }),
      ]),
    )

    expect(findings.map((f) => [f.severity, f.targetId, f.why, f.suggestion])).toEqual([
      [
        'info',
        'b->c',
        'This call can take up to 1 s, and hasty waits only 100 ms for b, though patient waits 5 s. Nothing in the drawing says whose requests come this far. If hasty\u2019s do, hasty gives up first, and every attempt after that is work nobody is waiting for.',
        'Check whether hasty\u2019s requests come this far. If they do, give this call a timeout that leaves room within what hasty waits. If not, put this question aside.',
      ],
    ])
    // The rule stays an invariant; this one finding is asked gently, so it cannot block the gate.
    expect(findings[0]).toMatchObject({ kind: 'advisory' })
    expect(findings[0]?.outcome).toBeUndefined()
  })

  it('distinguishes two requests from one caller and keeps the saved review key', () => {
    const drawing = (ms: number, labels: string[]) => model(
      [node('app', 'client'), node('server', 'service'), node('provider', 'service')],
      [
        ...[50000, 60000].map((timeoutMs, i): ModelEdge => ({
          ...edge('app', 'server', { timeoutMs }), id: 'request-' + i, label: labels[i] ?? '',
          evidence: { '': { origin: 'inferred' } },
        })),
        edge('server', 'provider', { timeoutMs: ms }),
      ],
    )
    const review = (ms: number, labels: string[]) => mergeFindings(askedBy(rule, drawing(ms, labels)))[0]!
    const labels = ['Ask or draft', 'Uploads']
    const advice = review(55000, labels)
    expect(advice.kind).toBe('advisory')
    expect(advice.why).toContain('50 s for “Ask or draft”')
    expect(advice.why).toContain('1 min for “Uploads”')
    expect(advice.suggestion).toContain('“Ask or draft”')
    expect(advice.why).not.toContain('though app waits')
    const saved = {
      ...advice,
      why: 'This call can take up to 55 s, and app waits only 50 s for server, though app waits 1 min. Nothing in the drawing says whose requests come this far. If app’s do, app gives up first, and every attempt after that is work nobody is waiting for.',
      suggestion: 'Check whether app’s requests come this far. If they do, give this call a timeout that leaves room within what app waits. If not, put this question aside.',
    }
    delete saved[originalReason]
    delete saved[originalSuggestion]
    expect(questionKey(advice)).toBe(questionKey(saved))
    const overrun = review(65000, labels)
    expect(overrun.outcome).toBe('unverified')
    expect(overrun.why).toContain('“Ask or draft”')
    expect(overrun.why).toContain('“Uploads”')
    expect(review(55000, []).why).toContain('50 s')
    expect(review(55000, ['Read', 'Read']).why).not.toContain('though app waits')
    expect(askedBy(rule, drawing(35000, labels))).toEqual([])
  })

  it('is quiet when a call fits within what every caller waits', () => {
    const within = model([node('patient', 'service'), node('hasty', 'service'), node('b', 'service'), node('c', 'service')], [
      edge('patient', 'b', { timeoutMs: 5000 }),
      edge('hasty', 'b', { timeoutMs: 1000 }),
      edge('b', 'c', { timeoutMs: 1000 }),
    ])

    expect(targets(within)).toEqual([])
  })

  it('returns unverified, naming the input, when the retries were inferred and nobody confirmed them', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }), evidence: { retries: { origin: 'inferred', tool: 'outline import' } } }],
    ))

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ kind: 'invariant', outcome: 'unverified', targetId: 'b->c' })
    expect(findings[0]?.why).toContain('This rests on the retries on this connection, which nobody has confirmed.')
    // The tool is shown beside the value elsewhere; it is not part of this question.
    expect(findings[0]?.why).not.toContain('outline import')
  })

  it('keeps unrelated timeout findings proven when a person assumes a retry count', () => {
    const findings = askedBy(rule, model(
      ['a', 'b', 'c', 'd'].map(id => node(id, 'service')),
      [edge('a', 'b', { timeoutMs: 100 }),
        { ...edge('b', 'c', { timeoutMs: 60, retries: 3 }), evidence: { retries: { origin: 'human', certainty: 'assumed' } } },
        edge('b', 'd', { timeoutMs: 200, retries: 0 })],
    ))
    expect(findings).toContainEqual(expect.objectContaining({ targetId: 'b->c', outcome: 'unverified' }))
    expect(findings).toContainEqual(expect.objectContaining({ targetId: 'b->d', outcome: 'violated' }))
  })

  it('returns unverified when the wait it compares against was generated', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [{ ...edge('a', 'b', { timeoutMs: 100 }), evidence: { timeoutMs: { origin: 'generated' } } }, edge('b', 'c', { timeoutMs: 60000, retries: 3 })],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the time that a waits for b, which nobody has confirmed.')
  })

  it('proves the overrun once every number it compares is confirmed', () => {
    const confirmed = { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }), evidence: { retries: confirmed } }],
    ))

    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'violated']])
    expect(findings[0]?.why).not.toContain('rests on')
  })

  // The overrun is proven only if this call is waited for, and its caller waits for the block: whether
  // either does is read from what its connection does. A guess of that leaves the overrun unverified.
  it('returns unverified, naming the waiting, when what this call or its caller\u2019s line does was inferred and nobody confirmed it', () => {
    const call = (guessed: 'a->b' | 'b->c') =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [
          { ...edge('a', 'b', { timeoutMs: 100, interaction: 'call' }), ...(guessed === 'a->b' ? { evidence: { interaction: { origin: 'inferred', tool: 'outline import' } } } : {}) },
          { ...edge('b', 'c', { timeoutMs: 150, interaction: 'call' }), ...(guessed === 'b->c' ? { evidence: { interaction: { origin: 'inferred', tool: 'outline import' } } } : {}) },
        ],
      )

    for (const line of ['a->b', 'b->c'] as const) {
      const findings = askedBy(rule, call(line))
      expect(findings.map((f) => [f.targetId, f.outcome]), line).toEqual([['b->c', 'unverified']])
      expect(findings[0]?.why, line).toContain(`This rests on whether ${line === 'a->b' ? 'a waits for b' : 'b waits for c'}, which nobody has confirmed.`)
      expect(findings[0]?.why, line).not.toContain('outline import')
    }
  })

  it('proves the overrun once what the lines do is confirmed, under the same saved question key', () => {
    const ask = (evidence: EvidenceRecord) =>
      askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', { timeoutMs: 100, interaction: 'call' }), { ...edge('b', 'c', { timeoutMs: 150, interaction: 'call' }), evidence }],
      ))[0]!

    const guessed = ask({ interaction: { origin: 'inferred', tool: 'outline import' } })
    const confirmed = ask({ interaction: { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } })

    expect([guessed.outcome, confirmed.outcome]).toEqual(['unverified', 'violated'])
    expect(confirmed.why).not.toContain('rests on')
    expect(questionKey(mergeFindings([guessed])[0]!)).toBe(questionKey(mergeFindings([confirmed])[0]!))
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
        [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 120, call: 'sync', ...props }), evidence }],
      )

    // Nothing says what the line does, so whether the caller waits is what is read: a guess of it is a doubt.
    const guessed = older({}, { call: { origin: 'inferred', tool: 'outline import' } })
    expect(outcomes(guessed)).toEqual([['b->c', 'unverified']])
    expect(askedBy(rule, guessed)[0]?.why).toContain('This rests on whether b waits for c, which nobody has confirmed.')

    // A person then says what the line does: that it calls and waits. The older guess is left beside it and is no longer read.
    const chosen = updateConnection(guessed, 'b->c', { interaction: 'call' })
    expect(chosen.edges[1]?.evidence).toEqual({ call: { origin: 'inferred', tool: 'outline import' } })
    expect(outcomes(chosen)).toEqual([['b->c', 'violated']])
    expect(askedBy(rule, chosen)[0]?.why).not.toContain('rests on')

    // The other way round: what the line does is the guess, and a confirmed older `call` beside it does not answer for it.
    const leftOver = { call: { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }, interaction: { origin: 'inferred' as const } }
    expect(outcomes(older({ interaction: 'call' }, leftOver))).toEqual([['b->c', 'unverified']])
  })

  it('counts a read and not a message, whatever is said of the evidence for what the line does', () => {
    const carries = (interaction: 'sends' | 'writes', evidence: EvidenceRecord) =>
      model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 60000, interaction }), evidence }])

    expect(targets(carries('sends', { interaction: { origin: 'inferred' } }))).toEqual([])
    expect(targets(carries('writes', { interaction: { origin: 'inferred' } }))).toEqual(['b->c'])
  })

  it('returns unverified when any caller it names waits on a guess, not only the most patient one', () => {
    const findings = askedBy(rule, model(
      [node('hasty', 'service'), node('steady', 'service'), node('b', 'service'), node('c', 'service')],
      [
        { ...edge('hasty', 'b', { timeoutMs: 100 }), evidence: { timeoutMs: { origin: 'generated' } } },
        edge('steady', 'b', { timeoutMs: 5000 }),
        edge('b', 'c', { timeoutMs: 60000, retries: 3 }),
      ],
    ))

    // The call outlasts the patient caller, so it is asked plainly; the guess beside it keeps it unverified.
    expect(findings.map((f) => [f.targetId, f.outcome])).toEqual([['b->c', 'unverified']])
    expect(findings[0]?.why).toContain('This rests on the time that hasty waits for b, which nobody has confirmed.')
  })

  it('decides the same whichever of two equal waits sorts last', () => {
    // The same drawing with the guess on the other one of two equal callers: the outcome must not
    // depend on which connection happens to be read as the most patient.
    const diagram = (guessed: 'a' | 'b') =>
      model([node('a', 'service'), node('b', 'service'), node('m', 'service'), node('c', 'service')], [
        guessed === 'a'
          ? { ...edge('a', 'm', { timeoutMs: 1000 }), evidence: { timeoutMs: { origin: 'generated' } } }
          : edge('a', 'm', { timeoutMs: 1000 }),
        guessed === 'b'
          ? { ...edge('b', 'm', { timeoutMs: 1000 }), evidence: { timeoutMs: { origin: 'generated' } } }
          : edge('b', 'm', { timeoutMs: 1000 }),
        edge('m', 'c', { timeoutMs: 60000, retries: 3 }),
      ])

    expect(askedBy(rule, diagram('a')).map((f) => f.outcome)).toEqual(['unverified'])
    expect(askedBy(rule, diagram('b')).map((f) => f.outcome)).toEqual(['unverified'])
  })

  // A caller can be left out of the comparison: its line is said not to wait, or to wait no chosen time. When that
  // is a guess, inferred or generated and nobody confirmed it, and the proof needs the caller left out — were it
  // counted, the call would outlast only the least patient caller, and the question would be the gentle one —
  // the result is unverified and names the caller, until the guess is confirmed.
  describe('a caller left out on a guess', () => {
    const generated = { origin: 'generated', tool: 'agent proposal' } as const
    /** `hasty` and `steady` call `b`, and `b` calls `c` for 600 ms. `steady` is read first when `first`. */
    const drawing = (steady: ModelEdge, first = false) => {
      const lines = first ? [steady, edge('hasty', 'b', { timeoutMs: 100 })] : [edge('hasty', 'b', { timeoutMs: 100 }), steady]
      return model([node('hasty', 'service'), node('steady', 'service'), node('b', 'service'), node('c', 'service')], [...lines, edge('b', 'c', { timeoutMs: 600 })])
    }
    const steady = (props: Props, evidence?: EvidenceRecord): ModelEdge => ({ ...edge('steady', 'b', props), ...(evidence === undefined ? {} : { evidence }) })
    const said = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => [f.targetId, f.severity, f.kind, f.outcome])
    const advisory = [['b->c', 'info', 'advisory', undefined]]
    const proven = [['b->c', 'warn', 'invariant', 'violated']]
    const doubted = [['b->c', 'warn', 'invariant', 'unverified']]

    it('asks the gentle question while the steadier caller waits, whichever is read first', () => {
      expect(said(drawing(steady({ timeoutMs: 1000 })))).toEqual(advisory)
      expect(said(drawing(steady({ timeoutMs: 1000 }), true))).toEqual(advisory)
    })

    it('returns unverified, naming the caller, when one is left out on a guess the proof needs, in either order', () => {
      const leftOut = [
        ['what the line does, generated', steady({ interaction: 'sends', timeoutMs: 1000 }, { interaction: generated }), 'whether steady waits for b'],
        ['an older guess that it does not wait', steady({ call: 'async', timeoutMs: 1000 }, { call: generated }), 'whether steady waits for b'],
        ['a generated zero for its time', steady({ call: 'sync', timeoutMs: 0 }, { timeoutMs: generated }), 'the time that steady waits for b'],
      ] as const
      for (const first of [false, true]) {
        for (const [what, line, doubt] of leftOut) {
          const findings = askedBy(rule, drawing(line, first))
          expect(said(drawing(line, first)), `${what}, first ${first}`).toEqual(doubted)
          expect(findings[0]?.why, `${what}, first ${first}`).toBe(`This call can take up to 600 ms, and hasty waits only 100 ms for b. ${WHY} This rests on ${doubt}, which nobody has confirmed.`)
        }
      }
    })

    it('proves the overrun once the guess is confirmed, under the same saved question key', () => {
      const confirmed = { ...generated, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }
      for (const [line, sure] of [
        [steady({ interaction: 'sends', timeoutMs: 1000 }, { interaction: generated }), steady({ interaction: 'sends', timeoutMs: 1000 }, { interaction: confirmed })],
        [steady({ call: 'async', timeoutMs: 1000 }, { call: generated }), steady({ call: 'async', timeoutMs: 1000 }, { call: confirmed })],
        [steady({ call: 'sync', timeoutMs: 0 }, { timeoutMs: generated }), steady({ call: 'sync', timeoutMs: 0 }, { timeoutMs: confirmed })],
      ] as const) {
        expect(said(drawing(sure)), JSON.stringify(sure.props)).toEqual(proven)
        expect(askedBy(rule, drawing(sure))[0]?.why).not.toContain('rests on')
        const keyOf = (m: ReturnType<typeof model>) => questionKey(mergeFindings(askedBy(rule, m))[0]!)
        expect(keyOf(drawing(line)), JSON.stringify(line.props)).toBe(keyOf(drawing(sure)))
      }
    })

    it('asks the gentle question again when the caller is put right', () => {
      // The proposal is corrected rather than confirmed: the caller waits 1,000 ms, as the file had it. The
      // form leaves the older guess beside the corrected value, and it is no longer read, as the caller is counted.
      expect(said(drawing(steady({ timeoutMs: 1000 }, { interaction: generated })))).toEqual(advisory)
      expect(said(drawing(steady({ interaction: 'call', timeoutMs: 1000 }, { interaction: generated })))).toEqual(advisory)
    })

    it('names a line added by the agent as the connection, when the proof needs it left out', () => {
      // The whole line is the agent's, marked as a whole, and it is said to send and to wait 1,000 ms.
      const added = drawing(steady({ interaction: 'sends', timeoutMs: 1000 }, { '': generated }))
      expect(said(added)).toEqual(doubted)
      expect(askedBy(rule, added)[0]?.why).toContain('This rests on the connection from steady to b, which nobody has confirmed.')
      // Said to wait no chosen time, it is named the same way: the time may be the agent's too.
      const untimed = drawing(steady({ call: 'sync' }, { '': generated }))
      expect(said(untimed)).toEqual(doubted)
      expect(askedBy(rule, untimed)[0]?.why).toContain('This rests on the connection from steady to b, which nobody has confirmed.')
    })

    it('names both the waiting and the time when both are guesses, and nothing once the waiting is a confirmed fact', () => {
      const both = drawing(steady({ call: 'async' }, { call: generated, timeoutMs: generated }))
      expect(said(both)).toEqual(doubted)
      expect(askedBy(rule, both)[0]?.why).toContain('This rests on whether steady waits for b, the time that steady waits for b, which nobody has confirmed.')
      // A line confirmed not to wait is left out for good, whatever is said of a time it then does not wait.
      const notWaiting = drawing(steady({ call: 'async' }, { call: { ...generated, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }, timeoutMs: generated }))
      expect(said(notWaiting)).toEqual(proven)
      expect(askedBy(rule, notWaiting)[0]?.why).not.toContain('rests on')
    })

    it('says nothing of a caller left out on a guess that could not change the proof, nor of one left out by a chosen fact', () => {
      // Were the line to wait, it would wait 50 ms, less than the call takes: the call outlasts every caller all the same.
      const short = drawing(steady({ interaction: 'sends', timeoutMs: 50 }, { interaction: generated }))
      expect(said(short)).toEqual(proven)
      expect(askedBy(rule, short)[0]?.why).not.toContain('rests on')
      // And a line said not to wait by a person, or waiting no chosen time by a person, is left out for good.
      expect(said(drawing(steady({ interaction: 'sends', timeoutMs: 1000 })))).toEqual(proven)
      expect(said(drawing(steady({ call: 'async', timeoutMs: 1000 })))).toEqual(proven)
      expect(said(drawing(steady({ call: 'sync', timeoutMs: 0 })))).toEqual(proven)
    })

    it('does not take a short time that is itself a guess as one that could not wait the call out', () => {
      // Both are the agent's: that the caller sends, and that it waits 50 ms. A time nobody confirmed may be
      // any time at all, so the caller may wait the call out after all, and the proof needs both left out.
      const both = steady({ interaction: 'sends', timeoutMs: 50 }, { interaction: generated, timeoutMs: generated })
      for (const first of [false, true]) {
        expect(said(drawing(both, first)), `first ${first}`).toEqual(doubted)
        expect(askedBy(rule, drawing(both, first))[0]?.why, `first ${first}`).toBe(`This call can take up to 600 ms, and hasty waits only 100 ms for b. ${WHY} This rests on whether steady waits for b, the time that steady waits for b, which nobody has confirmed.`)
      }
    })

    it('names the connection when a short time and the waiting are both on a line the agent added', () => {
      const added = drawing(steady({ interaction: 'sends', timeoutMs: 50 }, { '': generated }))
      expect(said(added)).toEqual(doubted)
      expect(askedBy(rule, added)[0]?.why).toContain('This rests on the connection from steady to b, which nobody has confirmed.')
    })

    it('proves the overrun again once either of the two guesses is confirmed, under the same saved question key', () => {
      const confirmed = { ...generated, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }
      const both = drawing(steady({ interaction: 'sends', timeoutMs: 50 }, { interaction: generated, timeoutMs: generated }))
      const keyOf = (m: ReturnType<typeof model>) => questionKey(mergeFindings(askedBy(rule, m))[0]!)
      // The time confirmed: were the line to wait, it would wait 50 ms, and the call outlasts it all the same.
      const timeSure = drawing(steady({ interaction: 'sends', timeoutMs: 50 }, { interaction: generated, timeoutMs: confirmed }))
      // The waiting confirmed: the caller is left out for good, whatever time it is then said to wait.
      const waitingSure = drawing(steady({ interaction: 'sends', timeoutMs: 50 }, { interaction: confirmed, timeoutMs: generated }))
      for (const [what, sure] of [
        ['the time', timeSure],
        ['the waiting', waitingSure],
      ] as const) {
        expect(said(sure), what).toEqual(proven)
        expect(askedBy(rule, sure)[0]?.why, what).not.toContain('rests on')
        expect(keyOf(sure), what).toBe(keyOf(both))
      }
    })

    it('asks the gentle question again when the two changes are put right', () => {
      // The proposal is corrected rather than confirmed: the caller waits 1,000 ms, as the file had it. The
      // guesses the form leaves beside the values are no longer read as doubts, as the caller is counted.
      expect(said(drawing(steady({ timeoutMs: 1000 }, { interaction: generated, timeoutMs: generated })))).toEqual(advisory)
      expect(said(drawing(steady({ interaction: 'call', timeoutMs: 1000 }, { interaction: generated, timeoutMs: generated })))).toEqual(advisory)
    })
  })

  it('names every input it rests on when two of them are guesses', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }), evidence: { timeoutMs: { origin: 'inferred' }, retries: { origin: 'generated' } } }],
    ))

    expect(findings[0]?.outcome).toBe('unverified')
    expect(findings[0]?.why).toContain('This rests on the time this connection waits, the retries on this connection, which nobody has confirmed.')
  })

  it('reads a guess about the connection as a whole, as an agent proposal is marked', () => {
    const findings = askedBy(rule, model(
      [node('a', 'service'), node('b', 'service'), node('c', 'service')],
      [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }), evidence: { '': { origin: 'generated', tool: 'agent proposal' } } }],
    ))

    expect(findings[0]?.outcome).toBe('unverified')
    expect(findings[0]?.why).toContain('This rests on the connection itself, which nobody has confirmed.')
  })

  it('keeps the saved question key across confirmation', () => {
    const keyOf = (evidence: EvidenceRecord) => {
      const [finding] = askedBy(rule, model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [edge('a', 'b', { timeoutMs: 100 }), { ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }), evidence }],
      ))
      return questionKey(mergeFindings([finding!])[0]!)
    }

    expect(keyOf({ retries: { origin: 'inferred', tool: 'outline import' } })).toBe(
      keyOf({ retries: { origin: 'inferred', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
    // A proposal is confirmed as a whole, and the key holds there too.
    expect(keyOf({ '': { origin: 'generated', tool: 'agent proposal' } })).toBe(
      keyOf({ '': { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }),
    )
  })

  it('asks nothing of a block that nothing calls within a chosen time', () => {
    expect(targets(model([node('b', 'service'), node('c', 'service')], [edge('b', 'c', { timeoutMs: 60000 })]))).toEqual([])
  })

  it('counts a read and a write as calls, and not a message or a stream', () => {
    const toQueue = model([node('a', 'service'), node('b', 'service'), node('q', 'queue')], [edge('a', 'b', { timeoutMs: 100 }), edge('b', 'q', { interaction: 'sends', timeoutMs: 60000 })])
    const toStream = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', { timeoutMs: 100 }), edge('b', 'c', { interaction: 'stream', timeoutMs: 60000 })])
    const toStore = model([node('a', 'service'), node('b', 'service'), node('db', 'database')], [edge('a', 'b', { timeoutMs: 100 }), edge('b', 'db', { interaction: 'writes', timeoutMs: 60000 })])

    expect(targets(toQueue)).toEqual([])
    expect(targets(toStream)).toEqual([])
    expect(targets(toStore)).toEqual(['b->db'])
  })

  it('asks nothing of a load balancer or a client app in the middle, which wait on their own settings', () => {
    const balancer = model([node('app', 'client'), node('lb', 'loadBalancer'), node('svc', 'service')], [edge('app', 'lb', { timeoutMs: 100 }), edge('lb', 'svc', { timeoutMs: 60000 })])

    expect(targets(balancer)).toEqual([])
  })

  // Only a service or a job is read in the middle, so what the block is is part of the proof. An agent's
  // proposal that turns a load balancer into one is marked as a whole, and until a person confirms the
  // block, the overrun that lets the rule see is unverified, naming the block.
  it('returns unverified, naming the block, when what the block is came from an agent and nobody confirmed it', () => {
    const generated = { origin: 'generated', tool: 'agent proposal' } as const
    const drawing = (type: string, evidence?: EvidenceRecord) =>
      model(
        [node('a', 'service'), { ...node('m', type), ...(evidence === undefined ? {} : { evidence }) }, node('c', 'service')],
        [edge('a', 'm', { timeoutMs: 100 }), edge('m', 'c', { timeoutMs: 600 })],
      )

    // As drawn: a load balancer waits on its own settings, so nothing is asked of it.
    expect(targets(drawing('loadBalancer'))).toEqual([])

    // Proposed: a service now, on the agent's word. The overrun is asked about, and is not proven.
    const proposed = askedBy(rule, drawing('service', { '': generated }))
    expect(proposed.map((f) => [f.targetId, f.outcome])).toEqual([['m->c', 'unverified']])
    expect(proposed[0]?.why).toContain('This rests on m being a service, which nobody has confirmed.')

    // Confirmed: the same overrun, proven.
    const confirmed = askedBy(rule, drawing('service', { '': { ...generated, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' } }))
    expect(confirmed.map((f) => [f.targetId, f.outcome])).toEqual([['m->c', 'violated']])
    expect(confirmed[0]?.why).not.toContain('rests on')

    // A job is read in the middle too, and named as what it is.
    expect(askedBy(rule, drawing('job', { '': generated }))[0]?.why).toContain('This rests on m being a job, which nobody has confirmed.')
  })

  // Both of Service B's waiting calls can outlast it: the long one to Service C, and its write to the database.
  it('asks about the two calls of the trap drawing that outlast what their caller waits', async () => {
    expect(asked(await openedTrap())).toEqual([
      ['e4', `With its 3 retries, this call can take up to 4 min, and Service A waits only 100 ms for Service B. ${WHY}`],
      ['e7', `This call can take up to 500 ms, and Service A waits only 100 ms for Service B. ${WHY}`],
    ])
  })
})
