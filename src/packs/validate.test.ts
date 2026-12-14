import { describe, expect, it } from 'vitest'
import { core } from './core/manifest.ts'
import { validateManifest } from './validate.ts'

/** What is wrong with a manifest, as the app would report it. Nothing when there is nothing. */
function problems(input: unknown): string[] {
  const result = validateManifest(input)
  return result.ok ? [] : result.errors
}

const whole = { id: 'privacy', name: 'Privacy', version: '1.0.0', description: 'Asks about personal data.' }
const vault = { type: 'vault', label: 'Vault', colour: '#111111', category: 'Data', defaults: {}, props: [] }
const rule = { id: 'asks', severity: 'high', appliesTo: ['node'], question: 'Why?', why: 'Because.' }

describe('validateManifest', () => {
  it('accepts the core pack, and packs that have only some of the parts', () => {
    expect(validateManifest(core)).toEqual({ ok: true, pack: core })
    expect(problems({ ...whole, palette: [vault], rules: [rule] })).toEqual([])
    expect(problems({ ...whole, palette: [vault] })).toEqual([])
    expect(problems({ ...whole, requires: ['core'], author: 'Someone', licence: 'MIT', notice: 'Guidance only.' })).toEqual([])
  })

  it('refuses something that is not a pack at all', () => {
    for (const input of [null, undefined, 'privacy', 42, []]) {
      expect(validateManifest(input)).toEqual({ ok: false, errors: ['the pack: must be an object'] })
    }
  })

  it('names what is missing, and where', () => {
    expect(problems({ id: 'x' })).toEqual(['name: is missing', 'version: is missing', 'description: is missing'])
    expect(problems({ ...whole, id: '' })).toEqual(['id: must not be empty'])
    expect(problems({ ...whole, requires: 'core' })).toEqual(['requires: must be an array of pack ids'])
  })

  it('checks a rule written as data', () => {
    const headless = { id: rule.id, severity: rule.severity, question: rule.question, why: rule.why }

    expect(problems({ ...whole, rules: [{ id: 'asks', severity: 'high', appliesTo: ['node'] }] })).toEqual([
      'rules[0].question: is missing',
      'rules[0].why: is missing',
    ])
    expect(problems({ ...whole, rules: [{ ...rule, severity: 'critical' }] })).toEqual(['rules[0].severity: must be one of "high", "warn", "info"'])
    expect(problems({ ...whole, rules: [{ ...rule, appliesTo: [] }] })).toEqual(['rules[0].appliesTo: must name at least one block type, "node" or "edge"'])
    expect(problems({ ...whole, rules: [{ ...rule, appliesTo: 'node' }] })).toEqual(['rules[0].appliesTo: must be an array'])
    expect(problems({ ...whole, rules: [{ ...headless, evaluate: () => [] }] })).toEqual([])
    expect(problems({ ...whole, rules: [{ ...rule, evaluate: 'ask somewhere else' }] })).toEqual(['rules[0].evaluate: must be a function'])
  })

  it('checks the condition of a rule', () => {
    expect(problems({ ...whole, rules: [{ ...rule, when: { eq: true } }] })).toEqual([
      'rules[0].when: must name a property ("prop") or ask about a connection',
    ])
    expect(problems({ ...whole, rules: [{ ...rule, when: { prop: 'sealed', equals: true } }] })).toEqual([
      'rules[0].when.equals: is not a comparison this app knows',
    ])
    expect(problems({ ...whole, rules: [{ ...rule, when: { all: [], any: [] } }] })).toEqual(['rules[0].when: must hold only one of "all", "any" or "not"'])
    expect(problems({ ...whole, rules: [{ ...rule, when: { all: [{ prop: 'a', eq: 1 }, 'sealed'] } }] })).toEqual(['rules[0].when.all[1]: must be an object'])
    expect(problems({ ...whole, rules: [{ ...rule, when: { prop: 'sealed', hasIncoming: false } }] })).toEqual([
      'rules[0].when.hasIncoming: must be true, or a condition on the connection',
    ])
    expect(problems({ ...whole, rules: [{ ...rule, when: { prop: 'sealed', in: 'none' } }] })).toEqual(['rules[0].when.in: must be an array'])
  })

  it('checks a palette entry and its fields', () => {
    const { label: _label, ...nameless } = vault
    expect(problems({ ...whole, palette: [nameless] })).toEqual(['palette[0].label: is missing'])
    expect(problems({ ...whole, palette: [{ ...vault, props: 'anything' }] })).toEqual(['palette[0].props: must be an array'])
    expect(problems({ ...whole, palette: [{ ...vault, props: [{ key: 'sealed', label: 'Sealed', type: 'maybe' }] }] })).toEqual([
      'palette[0].props[0].type: must be one of "number", "boolean", "enum", "multienum", "text"',
    ])
    expect(problems({ ...whole, palette: [{ ...vault, props: [{ key: 'sealed', label: 'Sealed', type: 'enum' }] }] })).toEqual([
      'palette[0].props[0].options: is missing',
    ])
    expect(problems({ ...whole, palette: [{ ...vault, props: [{ key: 'sealed', type: 'boolean' }] }] })).toEqual([
      'palette[0].props[0].label: is missing',
    ])
    expect(problems({ ...whole, palette: [{ ...vault, props: [{ key: 'sealed', label: 'Sealed', type: 'boolean' }] }] })).toEqual([])
  })

  it('checks a property extension', () => {
    const field = { key: 'dataClass', label: 'Data class', type: 'enum', options: [{ value: 'none', label: 'None' }] }

    expect(problems({ ...whole, propertyExtensions: [{ targets: [], props: [field] }] })).toEqual([
      'propertyExtensions[0].targets: must name "node", "edge" or at least one block type',
    ])
    expect(problems({ ...whole, propertyExtensions: [{ targets: ['node'], props: [] }] })).toEqual([])
  })

  it('checks the help for drawing: what comes next, the layers, the pieces and the examples', () => {
    const group = { id: 'grp1', type: 'group', name: 'Landing', props: {} }
    const piece = { id: 'zones', name: 'Zones', diagram: { nodes: [group], edges: [], layout: { grp1: { x: 0, y: 0, w: 480, h: 320 } } } }
    const example = { id: 'retail', name: 'Retail', model: { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [] } }

    expect(problems({ ...whole, suggestions: [{ from: 'service', to: 'database', reason: 'It keeps the data.' }] })).toEqual([])
    expect(problems({ ...whole, suggestions: [{ from: 'service', to: 'database' }] })).toEqual(['suggestions[0].reason: is missing'])
    expect(problems({ ...whole, suggestions: [{ from: 'service', to: 'database', reason: 'It keeps the data.', weight: -1 }] })).toEqual([
      'suggestions[0].weight: must be a number, 0 or more',
    ])

    expect(problems({ ...whole, layers: [{ id: 'raw', name: 'Raw' }] })).toEqual([])
    expect(problems({ ...whole, layers: [{ id: 'raw', name: 'Raw', orientation: 'sideways' }] })).toEqual(['layers[0].orientation: must be "column" or "row"'])
    expect(problems({ ...whole, layers: [{ name: 'Raw' }] })).toEqual(['layers[0].id: is missing'])

    expect(problems({ ...whole, starters: [piece] })).toEqual([])
    expect(problems({ ...whole, starters: [{ ...piece, diagram: { nodes: [] } }] })).toEqual(['starters[0].diagram: must hold "nodes", "edges" and "layout"'])
    expect(problems({ ...whole, starters: [{ ...piece, diagram: { ...piece.diagram, nodes: [{ type: 'group' }] } }] })).toEqual([
      'starters[0].diagram: every block and connection needs an id',
    ])
    expect(problems({ ...whole, starters: [{ ...piece, diagram: { ...piece.diagram, edges: [{ id: 'grp1', from: 'a', to: 'b', props: {} }] } }] })).toEqual([
      'starters[0].diagram: two things share an id',
    ])

    expect(problems({ ...whole, examples: [example] })).toEqual([])
    expect(problems({ ...whole, examples: [{ ...example, model: { nodes: [{ type: 'service' }] } }] })).toEqual(['examples[0].model: must hold "nodes" and "edges"'])
    expect(problems({ ...whole, examples: [{ ...example, model: { ...example.model, nodes: [{ id: 'a', type: 'service' }, { id: 'a', type: 'cache' }] } }] })).toEqual([
      'examples[0].model: two things share an id',
    ])
  })
})


describe('the address of a block on the documentation of its provider', () => {
  const documented = { ...vault, docs: 'https://docs.aws.amazon.com/lambda/' }

  it('is kept on a block that names it', () => {
    expect(problems({ ...whole, palette: [documented] })).toEqual([])
  })

  it('is optional, as it is on every block the packs before this one', () => {
    expect(problems({ ...whole, palette: [vault] })).toEqual([])
  })

  it('must be an address of the web, reached securely', () => {
    expect(problems({ ...whole, palette: [{ ...vault, docs: 'not an address' }] })).toEqual(['palette[0].docs: must be an address of the web, beginning "https://"'])
    expect(problems({ ...whole, palette: [{ ...vault, docs: 'http://docs.example.com/x' }] })).toEqual(['palette[0].docs: must be an address of the web, beginning "https://"'])
  })
})
