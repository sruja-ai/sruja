import { describe, expect, it } from 'vitest'
import { INTERACTIONS } from '../../model/connections.ts'
import { defaultProps } from '../../model/defaults.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { coreFindings } from '../../testing/fixtures.ts'
import { blockSummary } from '../../model/summary.ts'
import { groupPalette, isKindOf, searchPalette, suggestionsFor } from '../resolve.ts'
import { createRegistry, packsFor } from '../registry.ts'
import { runRules } from '../../rules/engine.ts'
import { core } from './manifest.ts'

describe('the General kind', () => {
  const contract = { type: 'contract', label: 'Contract', category: 'Teams', colour: '#64748B', extends: 'core.general' }
  const drawing = {
    ...model([node('general', 'core.general'), node('contract', 'contract')]),
    blocks: [contract],
    enabledRules: core.rules.map((rule) => rule.id),
  }
  const packs = packsFor(drawing, createRegistry([]))

  it('is an empty base and only offers its descendants as blocks to add', () => {
    expect(core.palette.find((entry) => entry.type === 'core.general')).toMatchObject({ label: 'General' })
    expect(defaultProps(packs, 'core.general')).toEqual({})
    expect(isKindOf(packs, 'contract', 'core.general')).toBe(true)
    expect(isKindOf(packs, 'core.general', 'unclassified')).toBe(false)
    expect(groupPalette(packs).flatMap(([, entries]) => entries.map((entry) => entry.type))).toContain('contract')
    expect(groupPalette(packs).flatMap(([, entries]) => entries.map((entry) => entry.type))).not.toContain('core.general')
    expect(searchPalette(packs, 'general')).toEqual([])
  })

  it('is asked nothing about its type with every core rule enabled', () => {
    expect(runRules(drawing, packs)).toEqual([])
  })

  it('still asks about a call loop, its timeouts and unconfirmed evidence', () => {
    const findings = runRules({
      ...drawing,
      nodes: [drawing.nodes[0]!, { ...drawing.nodes[1]!, evidence: { '': { origin: 'generated' } } }],
      edges: [edge('general', 'contract'), edge('contract', 'general')],
    }, packs)
    expect(findings.map(({ ruleId, targetId }) => [ruleId, targetId])).toEqual(expect.arrayContaining([
      ['core-unconfirmed-evidence', 'contract'],
      ['core-call-loop', 'general->contract'],
      ['core-no-timeout', 'general->contract'],
      ['core-no-timeout', 'contract->general'],
    ]))
    expect(findings).toHaveLength(4)
  })
})

/*
 * docs/core-pack-questions.md lists every question the core pack asks, in the words of the rules, so that a person can
 * read what the review will ask before drawing anything. This holds the two together.
 */
describe('the questions as the docs list them', () => {
  const [readme] = Object.values(import.meta.glob<string>('../../../README.md', { eager: true, query: '?raw', import: 'default' }))
  const [questionList] = Object.values(import.meta.glob<string>('../../../docs/core-pack-questions.md', { eager: true, query: '?raw', import: 'default' }))
  const [developerNotes] = Object.values(import.meta.glob<string>('../../../docs/development.md', { eager: true, query: '?raw', import: 'default' }))
  const rows = (questionList ?? '').split('\n').filter((line) => /^\| (High|Consider|Info) \|/.test(line))
  const strength = { high: 'High', warn: 'Consider', info: 'Info' } as const
  // A count from one to forty-nine, in words: "Sixteen", "Twenty-two", "Thirty".
  const inWords = (count: number) => {
    if (count < 20) return ONES[count - 1]
    const ten = ['Twenty', 'Thirty', 'Forty'][(Math.floor(count / 10) as 2 | 3 | 4) - 2]
    return count % 10 === 0 ? ten : `${ten}-${ONES[(count % 10) - 1]!.toLowerCase()}`
  }

  it('are every question a rule asks, in its own words and at its own strength', () => {
    expect(rows.length).toBeGreaterThan(0)
    for (const rule of core.rules) {
      const own = rows.filter((row) => row.includes(`| ${rule.question} |`))
      expect(own, rule.id).not.toHaveLength(0)
      expect(own.map((row) => row.split('|')[1]?.trim()), rule.id).toContain(strength[rule.severity])
    }
  })

  it('are counted, with the rules that ask them, in the sentence above the table, in the row of the pack and in the line about its folder', () => {
    const rules = inWords(core.rules.length)!.toLowerCase()

    expect(questionList?.toLowerCase()).toContain(`${inWords(rows.length)!.toLowerCase()} questions, from ${rules} rules`)
    expect(readme?.toLowerCase()).toContain(`and ${rules} rules.`)
    expect(developerNotes?.toLowerCase()).toContain(`and its ${rules} rules, one file each.`)
  })
})

/*
 * What a rule asks is either a decidable invariant, which the gate blocks on, or an advisory question,
 * which a person answers. Every core rule says which, so nothing depends on the default a rule without
 * a kind would inherit (#197).
 */
describe('the kind of each rule', () => {
  it('is declared by every core rule', () => {
    for (const rule of core.rules) {
      expect(['invariant', 'advisory'], rule.id).toContain(rule.kind)
    }
  })

  it('keeps the numeric rules invariants, and every judgment call advisory', () => {
    const invariants = core.rules.filter((rule) => rule.kind === 'invariant').map((rule) => rule.id).sort()
    expect(invariants).toEqual(['core-decision-database-access', 'core-latency-budget-chain', 'core-retry-amplification', 'core-timeout-budget', 'core-unconfirmed-evidence'])
  })
})

describe('what a connection can say', () => {
  it('is offered on every connection in any diagram, in the words of the app, among them the two for the inside of a program', () => {
    const field = core.edges?.props.find((prop) => prop.key === 'interaction')

    expect(field?.type).toBe('enum')
    if (field?.type === 'enum') expect(field.options).toEqual(INTERACTIONS.map(({ value, label }) => ({ value, label })))
    expect(Object.fromEntries(INTERACTIONS.map(({ value, label }) => [value, label]))).toMatchObject({ depends: 'Depends on', implements: 'Implements' })
  })
})

const ONES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']

/*
 * Every system has someone who uses it, and a diagram that cannot show them has nowhere for its
 * first connection to start. Core has a block for a person, outside the system and with nothing
 * of its own to ask about.
 */
describe('the user block', () => {
  const user = core.palette.find((entry) => entry.type === 'user')

  it('is a person outside the system, with no properties of its own', () => {
    expect(user).toMatchObject({ label: 'User', tags: ['outside'] })
    expect(user?.extends).toBeUndefined()
    expect(defaultProps([core], 'user')).toEqual({})
  })

  it('is asked nothing on its own', () => {
    expect(coreFindings(model([node('patient', 'user')]))).toEqual([])
  })

  it('suggests where a person enters the system: through an app of their own first, then its load balancer, then a service', () => {
    const next = suggestionsFor([core], 'user')

    expect(next.map((suggestion) => suggestion.type)).toEqual(['client', 'loadBalancer', 'service'])
    // The line to an app says a person uses it, and does not say they call it.
    expect(next[0]).toMatchObject({ interaction: 'uses' })
    expect(next.slice(1).every((suggestion) => suggestion.interaction === undefined)).toBe(true)
  })
})

describe('the client app block', () => {
  const client = core.palette.find((entry) => entry.type === 'client')

  it('is a program on a person\'s own device: outside the system, with nothing to ask about it', () => {
    expect(client).toMatchObject({ category: 'Clients', tags: ['outside'], defaults: {}, props: [] })
    expect(defaultProps([core], 'client')).toEqual({})
    expect(coreFindings(model([node('phone', 'client')], []))).toEqual([])
  })

  it('is found by what a person would type', () => {
    for (const word of ['app', 'client', 'phone', 'browser']) expect(searchPalette([core], word).map((entry) => entry.type)).toContain('client')
  })
})

describe('the job block', () => {
  const job = core.palette.find((entry) => entry.type === 'job')

  it('is work that starts from a clock or a trigger, and is not a service', () => {
    expect(job).toMatchObject({ category: 'Compute', defaults: { restartable: false, watched: false } })
    expect(defaultProps([core], 'job')).toEqual({ restartable: false, watched: false })
    expect(isKindOf([core], 'job', 'service')).toBe(false)
  })

  it('says under its name what has been decided about it', () => {
    expect(blockSummary([core], 'job', {})).toBe('')
    expect(blockSummary([core], 'job', { restartable: true })).toBe('can start again')
    expect(blockSummary([core], 'job', { restartable: true, watched: true })).toBe('can start again · watched')
  })
})

describe('the file store block', () => {
  const files = core.palette.find((entry) => entry.type === 'fileStore')

  it('keeps files, not rows: a store, but not a database to the rules', () => {
    expect(files).toMatchObject({ category: 'Data', tags: ['stores-data', 'stores-files'], defaults: { copies: 1, rebuildable: false } })
    expect(isKindOf([core], 'fileStore', 'database')).toBe(false)
  })

  it('says under its name how many copies there are, and whether it can be made again', () => {
    expect(blockSummary([core], 'fileStore', {})).toBe('1 copy')
    expect(blockSummary([core], 'fileStore', { copies: 3 })).toBe('3 copies')
    expect(blockSummary([core], 'fileStore', { copies: 3, rebuildable: true })).toBe('3 copies · can be made again')
  })
})

describe('what comes after a block', () => {
  it('is offered for every block a line can start from, and the likeliest comes first', () => {
    const after = (type: string) => suggestionsFor([core], type).map((next) => next.type)

    expect(after('client')).toEqual(['apiGateway', 'loadBalancer', 'identityProvider', 'service'])
    expect(after('loadBalancer')).toEqual(['service'])
    // The common blocks (spec 11) are offered where the design says: an index to read from and a log
    // to write to after a service, and the services that take from the log after it.
    expect(after('service')).toEqual(['database', 'cache', 'queue', 'searchIndex', 'eventLog', 'externalSystem'])
    expect(after('queue')).toEqual(['service', 'job'])
    expect(after('job')).toEqual(['database', 'fileStore', 'queue'])
    // A gateway is a kind of service, so it is offered everything a service is, and what comes after it.
    expect(after('apiGateway')).toEqual(['database', 'cache', 'queue', 'service', 'identityProvider', 'searchIndex', 'eventLog', 'externalSystem'])
    expect(after('eventLog')).toEqual(['service', 'job'])
    // Nothing comes after a store or a system run by someone else, nor after the kinds of them.
    for (const end of ['database', 'cache', 'fileStore', 'externalSystem', 'searchIndex', 'cdn', 'identityProvider']) expect(after(end)).toEqual([])
  })

  it('says what the new line does where that is not a call', () => {
    const said = Object.fromEntries(suggestionsFor([core], 'service').map((next) => [next.type, next.interaction]))
    expect(said).toEqual({ database: undefined, cache: 'reads', queue: 'sends', searchIndex: 'reads', eventLog: 'sends', externalSystem: undefined })
    expect(suggestionsFor([core], 'queue').map((next) => next.interaction)).toEqual(['takes', 'takes'])
  })
})

describe('the software system block', () => {
  const system = core.palette.find((entry) => entry.type === 'softwareSystem')

  it('is the system in the middle of a context diagram, with nothing of its own to ask about', () => {
    expect(system).toMatchObject({ category: 'Systems', defaults: {}, props: [] })
    expect(defaultProps([core], 'softwareSystem')).toEqual({})
    // A black box: what it is made of is drawn in the diagrams its parts open, so the questions are about what feeds it and what it feeds.
    expect(coreFindings(model([node('ours', 'softwareSystem')], []))).toEqual([])
    expect(isKindOf([core], 'softwareSystem', 'service')).toBe(false)
  })

  it('is found by what someone would type', () => {
    for (const word of ['system', 'software']) expect(searchPalette([core], word).map((entry) => entry.type)).toContain('softwareSystem')
  })
})
