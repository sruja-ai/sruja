import { describe, expect, it } from 'vitest'
import type { Model, Props } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { questionsAbout, questionKey, presentationKey, groupFindings, runRules, mergeFindings } from './engine.ts'
import { unansweredFindings } from './answered.ts'
import { findingKey, originalReason } from './types.ts'
import type { Rule } from './types.ts'
import { edge, model, node } from '../testing/fixtures.ts'

const asksAboutEdges: Rule = {
  id: 'asks-about-edges',
  severity: 'info',
  question: 'Why?',
  why: 'Because.',
  evaluate: ({ raise, edges }) => raise(edges),
}

const warnsAboutNodes: Rule = {
  id: 'warns-about-nodes',
  severity: 'warn',
  question: 'Why?',
  why: 'Because.',
  evaluate: ({ raise, nodes }) => raise(nodes),
}

const alarmsAboutNodes: Rule = {
  id: 'alarms-about-nodes',
  severity: 'high',
  question: 'Why?',
  why: 'Because.',
  evaluate: ({ raise, nodes }) => raise(nodes),
}

/** A rule that asks about the inside of a program, where no other rule is asked. */
const asksInside: Rule = { id: 'asks-inside', severity: 'info', question: 'Why?', why: 'Because.', inside: true, evaluate: ({ raise, nodes, edges }) => raise([...nodes, ...edges]) }

/** A small pack for the inside of one program: two kinds of block, both tagged as running in one process. */
const parts: PackManifest = {
  id: 'parts',
  name: 'Parts',
  version: '1.0.0',
  description: '',
  palette: [
    { type: 'part', label: 'Part', colour: '#4f6bed', category: 'Inside', tags: ['in-process'], defaults: {}, props: [] },
    { type: 'port', label: 'Port', colour: '#7a5af8', category: 'Inside', tags: ['in-process'], defaults: {}, props: [] },
  ],
  rules: [],
}

function pack(id: string, rules: Rule[], edgeDefaults: Props = {}): PackManifest {
  return { id, name: id, version: '1.0.0', description: '', palette: [], edges: { defaults: edgeDefaults, props: [] }, rules }
}

describe('runRules', () => {
  it('asks nothing about a block that only stands for one drawn in full in another diagram', () => {
    const detail = model([{ ...node('a', 'thing'), standIn: true }, node('b', 'thing')], [edge('a', 'b')])

    expect(runRules(detail, [pack('one', [warnsAboutNodes])]).map((finding) => finding.targetId)).toEqual(['b'])
  })

  it('asks nothing of a line inside one process, whatever it says, unless the rule asks about the inside of a program', () => {
    // A call, which waits, and a dependency: both are inside one process when both blocks are of a pack for that.
    const ways: Props[] = [{}, { interaction: 'depends' }]
    for (const says of ways) {
      const inside = model([node('a', 'part'), node('b', 'port')], [edge('a', 'b', says)])
      expect(runRules(inside, [pack('one', [asksAboutEdges]), parts]).map((finding) => finding.ruleId), JSON.stringify(says)).toEqual([])
      expect(runRules(inside, [pack('one', [asksAboutEdges, asksInside]), parts]).map((finding) => finding.ruleId)).toEqual(['asks-inside', 'asks-inside', 'asks-inside'])
    }
  })

  it('asks nothing of a line that depends on something or implements it, between any blocks, unless the rule asks about the inside', () => {
    for (const interaction of ['depends', 'implements']) {
      const dependency = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', { interaction })])
      // Only what is asked of the line: the rules of the core pack ask about the store at its head as they always do.
      expect(runRules(dependency, [core, pack('one', [asksAboutEdges, asksInside])]).filter((finding) => finding.targetId === 'a->b').map((finding) => finding.ruleId), interaction).toEqual(['asks-inside'])
    }
  })

  it('asks about a line that leaves the program, and about the blocks of the pack themselves', () => {
    const leaving = model([node('a', 'part'), node('b', 'port'), node('db', 'database')], [edge('a', 'b'), edge('b', 'db')])

    expect(runRules(leaving, [pack('one', [asksAboutEdges, warnsAboutNodes]), parts]).map((finding) => `${finding.ruleId} ${finding.targetId}`)).toEqual([
      'warns-about-nodes a',
      'warns-about-nodes b',
      'warns-about-nodes db',
      'asks-about-edges b->db',
    ])
  })

  it('is asked of a stand-in only by a rule that asks about the inside of a program', () => {
    const detail = model([{ ...node('a', 'thing'), standIn: true }, node('b', 'thing')], [edge('a', 'b')])

    // A line joined to a stand-in is not a stand-in: it is asked about as any line is.
    expect(runRules(detail, [pack('one', [asksAboutEdges, warnsAboutNodes, asksInside])]).map((finding) => `${finding.ruleId} ${finding.targetId}`)).toEqual([
      'warns-about-nodes b',
      'asks-about-edges a->b',
      'asks-inside a',
      'asks-inside b',
      'asks-inside a->b',
    ])
  })

  it('leaves out what was put aside for a rule that asks about the inside, as for any other', () => {
    const inside = model([node('a', 'part'), node('b', 'port')], [edge('a', 'b')], ['asks-inside:a->b'])
    const ofTheLine = (findings: ReturnType<typeof runRules>) => findings.filter((finding) => finding.targetId === 'a->b')

    expect(ofTheLine(runRules(inside, [pack('one', [asksInside]), parts]))).toEqual([])
    expect(ofTheLine(runRules(inside, [pack('one', [asksInside]), parts], { includeDismissed: true }))).toHaveLength(1)
  })

  it('asks the rules of the core pack nothing of a line that depends on something, where they would ask of a call', () => {
    // With retries set and no timeout, a call is asked about hanging, about the breaker and about going through twice.
    const call = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', { retries: 2, timeoutMs: 0 })])
    const dependency = model([node('a', 'service'), node('b', 'service')], [edge('a', 'b', { interaction: 'depends', retries: 2, timeoutMs: 0 })])

    expect(runRules(call, [core]).filter((finding) => finding.targetId === 'a->b').length).toBeGreaterThan(0)
    expect(runRules(dependency, [core]).filter((finding) => finding.targetId === 'a->b')).toEqual([])
  })

  it('names the pack and the rule on every finding', () => {
    const findings = runRules(model([node('a', 'thing')], [edge('a', 'b')]), [
      pack('one', [asksAboutEdges]),
      pack('two', [warnsAboutNodes]),
    ])

    // Least severe last: the node warning comes before the edge question.
    expect(findings).toEqual([
      {
        ruleId: 'warns-about-nodes',
        packId: 'two',
        severity: 'warn',
        targetId: 'a',
        question: 'Why?',
        why: 'Because.',
      },
      {
        ruleId: 'asks-about-edges',
        packId: 'one',
        severity: 'info',
        targetId: 'a->b',
        question: 'Why?',
        why: 'Because.',
      },
    ])
  })

  it('puts the most severe findings first and keeps order within a severity', () => {
    const findings = runRules(model([node('a', 'thing'), node('b', 'thing')], [edge('a', 'b')]), [
      pack('one', [asksAboutEdges, warnsAboutNodes]),
      pack('two', [alarmsAboutNodes]),
    ])

    expect(findings.map((f) => `${f.severity} ${f.ruleId} ${f.targetId}`)).toEqual([
      'high alarms-about-nodes a',
      'high alarms-about-nodes b',
      'warn warns-about-nodes a',
      'warn warns-about-nodes b',
      'info asks-about-edges a->b',
    ])
  })

  it('leaves out a finding that was dismissed for its target', () => {
    const findings = runRules(model([node('a', 'thing'), node('b', 'thing')], [], ['alarms-about-nodes:a']), [
      pack('one', [alarmsAboutNodes]),
    ])

    expect(findings.map((f) => f.targetId)).toEqual(['b'])
  })

  it('can include what was dismissed, for a panel that lets a question be restored', () => {
    const findings = runRules(model([node('a', 'thing')], [], ['alarms-about-nodes:a']), [pack('one', [alarmsAboutNodes])], {
      includeDismissed: true,
    })

    expect(findings.map((f) => f.targetId)).toEqual(['a'])
  })

  it('keeps a dismissal for one target from hiding the same rule on another target', () => {
    const findings = runRules(model([node('a', 'thing'), node('b', 'thing')], [], ['alarms-about-nodes:a']), [
      pack('one', [alarmsAboutNodes]),
    ])

    expect(findings.map((f) => f.targetId)).toEqual(['b'])
  })

  it('fills in a property the model left out with the default for its type', () => {
    const seen: string[] = []
    const readsCall: Rule = {
      id: 'reads-call',
      severity: 'info',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, propsOf, edges }) => {
        for (const edge of edges) seen.push(String(propsOf(edge).call))
        return raise([])
      },
    }

    // The connection stores nothing, so what the rule reads can only have come from the default.
    runRules(model([node('a', 'thing')], [edge('a', 'a')]), [pack('one', [readsCall], { call: 'async' })])

    expect(seen).toEqual(['async'])
  })

  it('lets a rule written as code ask with another strength and other words than its own, about some of what worries it', () => {
    const decides: Rule = {
      id: 'decides',
      severity: 'high',
      question: 'Why?',
      why: 'Because.',
      suggestion: 'Do this.',
      evaluate: ({ raise, nodes }) => [...raise(nodes.slice(0, 1)), ...raise(nodes.slice(1), { severity: 'warn', why: 'Not yet.', suggestion: 'Decide.' })],
    }

    expect(runRules(model([node('a', 'thing'), node('b', 'thing')], []), [pack('one', [decides])])).toEqual([
      // The question stays the rule's own, so a question put aside stays put aside; the gentle one comes after the firm one.
      { ruleId: 'decides', packId: 'one', severity: 'high', targetId: 'a', question: 'Why?', why: 'Because.', suggestion: 'Do this.' },
      { ruleId: 'decides', packId: 'one', severity: 'warn', targetId: 'b', question: 'Why?', why: 'Not yet.', suggestion: 'Decide.' },
    ])
  })

  it('lets a stored property win over the default', () => {
    const seen: string[] = []
    const readsCall: Rule = {
      id: 'reads-call',
      severity: 'info',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, propsOf, edges }) => {
        for (const edge of edges) seen.push(String(propsOf(edge).call))
        return raise([])
      },
    }

    runRules(model([node('a', 'thing')], [edge('a', 'a', { call: 'sync' })]), [pack('one', [readsCall], { call: 'async' })])

    expect(seen).toEqual(['sync'])
  })

  // An advisory has no outcome: only an invariant is proven or unverified. Whatever the rule passes
  // beside an advisory kind — its own, or one asked for in the raise — none may stay on the finding.
  it('leaves an advisory no outcome, whatever the rule passes with it', () => {
    const rules: Rule[] = [
      { id: 'advisory-own-outcome', severity: 'warn', kind: 'advisory', question: 'Why?', why: 'Because.', evaluate: ({ raise, nodes }) => raise(nodes, { outcome: 'violated' }) },
      { id: 'advisory-asked-outcome', severity: 'warn', kind: 'advisory', question: 'Why?', why: 'Because.', evaluate: ({ raise, nodes }) => raise(nodes, { kind: 'advisory', outcome: 'violated' }) },
    ]
    const findings = runRules(model([node('a', 'thing')], []), [pack('one', rules)])

    expect(findings.map((finding) => finding.outcome)).toEqual([undefined, undefined])
  })

  // The outcome follows from the kind a finding ends with: an invariant is proven unless the rule says
  // it rests on an unconfirmed input, and an advisory has none. That holds whichever way the kind was
  // decided — the rule's own, asked for in the raise, or left unsaid, which asks advisory questions.
  it('gives a finding the outcome of the kind it ends with, whether that was the rule\u2019s own, asked for, or left unsaid', () => {
    const three = model([node('a', 'thing'), node('b', 'thing'), node('c', 'thing')], [])
    const mixed: Rule = {
      id: 'mixed',
      severity: 'warn',
      kind: 'advisory',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!]), ...raise([nodes[1]!], { kind: 'invariant' }), ...raise([nodes[2]!], { kind: 'invariant', outcome: 'unverified' })],
    }
    const { kind: _unsaid, ...unsaidRule } = mixed
    const unsaid: Rule = {
      ...unsaidRule,
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { outcome: 'violated' }), ...raise([nodes[1]!], { kind: 'advisory', outcome: 'unverified' }), ...raise([nodes[2]!], { kind: 'invariant' })],
    }

    expect(runRules(three, [pack('one', [mixed])]).map((finding) => [finding.kind, finding.outcome])).toEqual([
      ['advisory', undefined],
      ['invariant', 'violated'],
      ['invariant', 'unverified'],
    ])
    expect(runRules(three, [pack('one', [unsaid])]).map((finding) => [finding.kind, finding.outcome])).toEqual([
      [undefined, undefined],
      ['advisory', undefined],
      ['invariant', 'violated'],
    ])
  })

  it('lets a rule ask whether a block carries a tag, its own or the one of a block it extends', () => {
    const seen: string[] = []
    const readsTags: Rule = {
      id: 'reads-tags',
      severity: 'info',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes, isTagged }) => {
        for (const node of nodes) if (isTagged(node, 'stores-data')) seen.push(node.id)
        return raise([])
      },
    }
    // Only the blocks of the two packs are wanted here, so neither pack's own rules are asked.
    const blocksOnly = (manifest: PackManifest): PackManifest => ({ ...manifest, rules: [] })
    const stores = model([node('db', 'database'), node('cache', 'cache'), node('q', 'queue'), node('records', 'patientRecordStore')], [])

    runRules(stores, [blocksOnly(core), blocksOnly(healthcare), pack('one', [readsTags])])

    // A queue holds messages and is not a store; the pack's record store is a database, and is.
    expect(seen).toEqual(['db', 'cache', 'records'])
  })
})

describe('core rules and pack blocks', () => {
  it('ask about a pack block that is a special kind of a core block', () => {
    const models: PackManifest = {
      id: 'models',
      name: 'Models',
      version: '1.0.0',
      description: '',
      palette: [{ type: 'model', label: 'Model', icon: 'model', colour: '#333333', category: 'Compute', extends: 'service', defaults: {}, props: [] }],
      rules: [],
    }
    const stores: PackManifest = {
      ...models,
      id: 'stores',
      palette: [{ type: 'records', label: 'Records', icon: 'records', colour: '#333333', category: 'Data', extends: 'database', defaults: {}, props: [] }],
    }

    const system = model([node('svc1', 'service', { instances: 2 }), node('model1', 'model', { instances: 1 }), node('records1', 'records')], [
      edge('svc1', 'model1'),
      edge('svc1', 'records1'),
    ])

    const asked = runRules(system, [core, models, stores]).map((finding) => `${finding.ruleId}:${finding.targetId}`)

    expect(asked).toEqual(expect.arrayContaining(['core-single-instance-service:model1', 'core-db-no-replica:records1', 'core-db-no-cache:records1']))
  })
})

describe('groupFindings', () => {
  it('puts each question with the pack that raised it, in the order the packs are active', () => {
    const findings = runRules(model([node('a', 'thing')], [edge('a', 'b')]), [pack('one', [asksAboutEdges]), pack('two', [warnsAboutNodes])])

    expect(groupFindings(findings, [pack('one', []), pack('two', [])]).map(([pack, own]) => [pack.id, own.map((asked) => asked.ruleId)])).toEqual([
      ['one', ['asks-about-edges']],
      ['two', ['warns-about-nodes']],
    ])
  })

  it('leaves out a pack with nothing to ask', () => {
    expect(groupFindings([], [pack('one', [])])).toEqual([])
  })

  it('keeps what one rule asks with the same words as one question, about each thing it is asked of', () => {
    const findings = runRules(model([node('a', 'thing'), node('b', 'thing'), node('c', 'thing')]), [pack('one', [warnsAboutNodes])])

    expect(groupFindings(findings, [pack('one', [])]).map(([, own]) => own.map((asked) => asked.findings.map((finding) => finding.targetId)))).toEqual([[['a', 'b', 'c']]])
  })

  it('asks apart what one rule asks at two strengths, the firmer first', () => {
    // Firmly about the first block, and gently about the rest: the way the timeout is asked about.
    const asksTwoWays: Rule = {
      id: 'asks-two-ways',
      severity: 'warn',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { severity: 'high' }), ...raise(nodes.slice(1))],
    }
    const findings = runRules(model([node('a', 'thing'), node('b', 'thing'), node('c', 'thing')]), [pack('one', [asksTwoWays])])

    expect(groupFindings(findings, [pack('one', [])]).map(([, own]) => own.map((asked) => [asked.severity, asked.findings.map((finding) => finding.targetId)]))).toEqual([
      [
        ['high', ['a']],
        ['warn', ['b', 'c']],
      ],
    ])
  })
})

describe('the questions about one block or connection', () => {
  // Firmly about the first block and gently about the rest, as the timeout is asked about.
  const asksTwoWays: Rule = {
    id: 'asks-two-ways',
    severity: 'warn',
    question: 'Why?',
    why: 'Because.',
    evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { severity: 'high' }), ...raise(nodes.slice(1))],
  }
  // That, about every block for another reason, and about the connection.
  const findings = () =>
    runRules(model([node('a', 'thing'), node('b', 'thing'), node('c', 'thing')], [edge('a', 'b')]), [
      pack('one', [asksTwoWays, warnsAboutNodes, asksAboutEdges]),
    ])

  it('are the cards that ask of it, each cut down to that one thing, and each known as its card is', () => {
    const asked = findings()
    const cards = new Map(groupFindings(asked, [pack('one', [])])[0]![1].map((card) => [questionKey(card), card]))

    for (const target of ['b', 'a->b']) {
      for (const mine of questionsAbout(asked, target)) {
        const card = cards.get(questionKey(mine))
        expect(card).toBeDefined()
        expect(mine).toEqual({ ...card, findings: card!.findings.filter((finding) => finding.targetId === target) })
      }
    }

    expect(questionsAbout(asked, 'b').length).toBe(2)
    expect(questionsAbout(asked, 'a->b').length).toBe(1)
  })

  it('are the most severe first, and none for a thing nothing is asked of', () => {
    expect(questionsAbout(findings(), 'a').map((asked) => asked.severity)).toEqual(['high', 'warn'])
    expect(questionsAbout(findings(), 'elsewhere')).toEqual([])
  })
})

describe('what a question is known by', () => {
  const keyOf = (rule: Rule, dismissed: string[] = []) =>
    groupFindings(runRules(model([node('a', 'thing'), node('b', 'thing'), node('c', 'thing')], [], dismissed), [pack('one', [rule])]), [pack('one', [])])[0]?.[1].map(questionKey)

  it('stays the same when one of the blocks it asks about is put aside', () => {
    const asksTwoWays: Rule = {
      id: 'asks-two-ways',
      severity: 'warn',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { severity: 'high' }), ...raise(nodes.slice(1))],
    }
    const before = keyOf(asksTwoWays)

    expect(keyOf(asksTwoWays, ['asks-two-ways:b'])).toEqual(before)
    // The two strengths are two questions, known apart.
    expect(new Set(before).size).toBe(2)
  })

  it('tells apart two questions of one rule asked with different words', () => {
    const asksTwoWays: Rule = {
      id: 'asks-with-two-reasons',
      severity: 'warn',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { why: 'For another reason.' }), ...raise(nodes.slice(1))],
    }

    expect(new Set(keyOf(asksTwoWays)).size).toBe(2)
  })
})

describe('a question the healthcare pack asks of several stores', () => {
  /** Four data stores that hold personal data, with no retention period on any. The pack asks of each. */
  const fourStores = (dismissed: string[] = []) =>
    model(
      ['raw', 'curated', 'analytics', 'registry'].map((id) => node(id, 'database', { dataClass: 'personal' })),
      [],
      dismissed,
      [
        { id: core.id, version: core.version },
        { id: healthcare.id, version: healthcare.version },
      ],
    )

  /** The question about the retention period, as the review draws it: one card, or none. */
  const retentionAsked = (m: Model) =>
    groupFindings(runRules(m, [core, healthcare]), [core, healthcare])
      .find(([pack]) => pack.id === healthcare.id)?.[1]
      .find((asked) => asked.ruleId === 'hc-no-retention-period')

  it('is one card naming the four blocks', () => {
    expect(retentionAsked(fourStores())?.findings.map((finding) => finding.targetId)).toEqual(['raw', 'curated', 'analytics', 'registry'])
  })

  it('names three once one of the blocks is put aside', () => {
    const one = findingKey({ ruleId: 'hc-no-retention-period', targetId: 'curated' })

    expect(retentionAsked(fourStores([one]))?.findings.map((finding) => finding.targetId)).toEqual(['raw', 'analytics', 'registry'])
  })
})

describe('questionKey', () => {
  const keyOf = (kind?: 'invariant' | 'advisory', outcome?: 'violated' | 'unverified') =>
    questionKey(
      mergeFindings([
        {
          ruleId: 'asks',
          packId: 'p',
          severity: 'warn',
          targetId: 't',
          question: 'Why?',
          why: 'Because.',
          ...(kind === undefined ? {} : { kind }),
          ...(outcome === undefined ? {} : { outcome }),
        },
      ])[0]!,
    )

  it('keeps the key a legacy advisory question always had, so pinned comments still find it', () => {
    expect(keyOf()).toBe('p:asks:warn:Because.:')
  })

  it('does not change with the classification, since the key is saved in the diagram', () => {
    expect(keyOf('invariant', 'violated')).toBe(keyOf())
    expect(keyOf('invariant', 'unverified')).toBe(keyOf())
    expect(keyOf('advisory')).toBe(keyOf())
  })
})

describe('mergeFindings', () => {
  const findingOf = (targetId: string, outcome?: 'violated' | 'unverified') => ({
    ruleId: 'asks',
    packId: 'p',
    severity: 'warn' as const,
    targetId,
    question: 'Why?',
    why: 'Because.',
    kind: 'invariant' as const,
    ...(outcome === undefined ? {} : { outcome }),
  })

  it('keeps findings of one rule together while they read the same', () => {
    const questions = mergeFindings([findingOf('t1', 'violated'), findingOf('t2', 'violated')])

    expect(questions).toHaveLength(1)
    expect(questions[0]?.findings.map((finding) => finding.targetId)).toEqual(['t1', 't2'])
  })

  it('keeps a proven result and an unverified one on two cards, so each says one thing about how it came out', () => {
    const questions = mergeFindings([findingOf('t1', 'violated'), findingOf('t2', 'unverified')])

    expect(questions.map((question) => [question.outcome, ...question.findings.map((finding) => finding.targetId)])).toEqual([
      ['violated', 't1'],
      ['unverified', 't2'],
    ])
    // The saved key never carried the outcome, so a comment or note still finds both cards.
    expect(questionKey(questions[0]!)).toBe(questionKey(questions[1]!))
  })

  it('keeps two unverified findings apart when the doubts they name differ', () => {
    const cards = mergeFindings([
      { ...findingOf('t1', 'unverified'), why: 'Because. This rests on the promise on a to b, which nobody has confirmed.', [originalReason]: 'Because.' },
      { ...findingOf('t2', 'unverified'), why: 'Because. This rests on the promise on b to c, which nobody has confirmed.', [originalReason]: 'Because.' },
    ])

    expect(cards.map((question) => question.why)).toEqual([
      'Because. This rests on the promise on a to b, which nobody has confirmed.',
      'Because. This rests on the promise on b to c, which nobody has confirmed.',
    ])
    // The saved key keeps the plain words, so a comment or note still finds both cards.
    expect(questionKey(cards[0]!)).toBe(questionKey(cards[1]!))
    // On screen the two cards keep their own names, as do they against a proven one.
    const names = [cards[0]!, cards[1]!, mergeFindings([{ ...findingOf('t3', 'violated'), why: 'Because.' }])[0]!].map(presentationKey)
    expect(new Set(names).size).toBe(3)
  })

  // A rule may ask advisory questions by default and prove something about one of its targets. The two
  // are two cards — a question a person answers and a fact the gate blocks on — whichever is raised first.
  it('keeps an advisory finding and an invariant one of one rule on two cards, in either order', () => {
    const mixed: Rule = {
      id: 'mixed',
      severity: 'warn',
      kind: 'advisory',
      question: 'Why?',
      why: 'Because.',
      evaluate: ({ raise, nodes }) => [...raise([nodes[0]!]), ...raise([nodes[1]!], { kind: 'invariant' })],
    }
    const invariantFirst: Rule = { ...mixed, evaluate: ({ raise, nodes }) => [...raise([nodes[0]!], { kind: 'invariant' }), ...raise([nodes[1]!])] }

    for (const rule of [mixed, invariantFirst]) {
      const findings = runRules(model([node('a', 'thing'), node('b', 'thing')], []), [pack('one', [rule])])
      const cards = mergeFindings(findings)
      expect(cards.map((card) => [card.kind, card.outcome, card.findings.map((finding) => finding.targetId)])).toEqual(
        findings.map((finding) => [finding.kind, finding.outcome, [finding.targetId]]),
      )
      // The saved key never carried the kind, so a comment or note still finds both cards; on screen they are known apart.
      expect(new Set(cards.map(questionKey)).size).toBe(1)
      expect(new Set(cards.map(presentationKey)).size).toBe(2)
    }
  })

  // A rule that assembles its findings itself may leave an invariant without an outcome. Two kinds are
  // still two cards; a kind left unsaid is the advisory one, and sits with it.
  it('keeps two kinds of one rule on two cards whatever their outcomes, and reads an unsaid kind as advisory', () => {
    const unsaidOf = (targetId: string): Omit<ReturnType<typeof findingOf>, 'kind'> => {
      const { kind: _kind, ...finding } = findingOf(targetId)
      return finding
    }

    expect(mergeFindings([{ ...findingOf('t1'), kind: 'advisory' }, findingOf('t2')]).map((card) => [card.kind, card.findings.map((finding) => finding.targetId)])).toEqual([
      ['advisory', ['t1']],
      ['invariant', ['t2']],
    ])
    expect(mergeFindings([unsaidOf('t1'), { ...findingOf('t2'), kind: 'advisory' }]).map((card) => card.findings.map((finding) => finding.targetId))).toEqual([['t1', 't2']])
    expect(mergeFindings([unsaidOf('t1'), findingOf('t2')]).map((card) => [card.kind, card.findings.map((finding) => finding.targetId)])).toEqual([
      [undefined, ['t1']],
      ['invariant', ['t2']],
    ])
  })
})

describe('what an answer answers', () => {
  // One rule asks the same words of two calls; one came out unverified. The two cards share the
  // question's saved key and differ in how they came out.
  const drawing = (targets: readonly string[]) => ({
    ...model(
      [node('a', 'service'), node('b', 'service'), node('c1', 'service'), node('c2', 'service')],
      [
        edge('a', 'b', { timeoutMs: 100 }),
        { ...edge('b', 'c1', { timeoutMs: 60000, retries: 3 }), evidence: { retries: { origin: 'inferred', tool: 'outline import' } } },
        edge('b', 'c2', { timeoutMs: 60000, retries: 3 }),
      ],
    ),
    comments: targets.map((target, at) => ({ id: `c${at}`, target, author: 'Ada', at: '2026-12-21T00:00:00Z', text: 'Checked against the source.' })),
  })
  const openOf = (m: Model) =>
    unansweredFindings(m, runRules(m, [core]).filter((finding) => finding.ruleId === 'core-timeout-budget')).map((finding) => finding.targetId).sort()
  const keys = () => mergeFindings(runRules(drawing([]), [core]).filter((finding) => finding.ruleId === 'core-timeout-budget')).map((question) => [question.outcome ?? '', questionKey(question), presentationKey(question)] as const)

  it('asks both cards while nothing is answered', () => {
    expect(openOf(drawing([]))).toEqual(['b->c1', 'b->c2'])
  })

  it('takes an answer kept under the question key by an older version as answering the family', () => {
    const [, family] = keys()[0]!
    expect(openOf(drawing([family]))).toEqual([])
  })

  it('asks both cards again once the answer is gone, whatever each came out as', () => {
    const [, family] = keys()[0]!
    const answered = drawing([family])
    expect(openOf({ ...answered, comments: [] })).toEqual(['b->c1', 'b->c2'])
  })
})
