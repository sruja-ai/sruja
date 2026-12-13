import { describe, expect, it } from 'vitest'
import { icons } from '../../canvas/iconSet.ts'
import { defaultProps } from '../../model/defaults.ts'
import { sectionsOfEdge } from '../properties.ts'
import { runRules } from '../../rules/engine.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { core } from '../core/manifest.ts'
import { searchPalette, suggestionsFor } from '../resolve.ts'
import { validateManifest } from '../validate.ts'
import { manifest } from './manifest.ts'

const packs = [core, manifest]
const block = (id: string, type: string) => node(id, type)
const types = () => (manifest.palette ?? []).map((entry) => entry.type)
/** What the first section of a line's form offers, by the key of each property. */
const offered = (m: ReturnType<typeof model>, at = 0) => sectionsOfEdge(packs, m.edges[at]!, m)[0]?.fields.map((field) => field.key)

describe('the Component design pack', () => {
  it('is well-formed, and needs the core pack', () => {
    expect(validateManifest(manifest)).toEqual({ ok: true, pack: manifest })
    expect(manifest.id).toBe('component-design')
    expect(manifest.name).toBe('Component design')
    expect(manifest.requires).toEqual(['core'])
  })

  it('gives its rules ids with the pack\u2019s own prefix, never repeats one, and each says it asks about the inside of a program', () => {
    const rules = manifest.rules ?? []

    expect(rules.map((rule) => rule.id)).toEqual(['cd-dependency-circle', 'cd-layer-reaching-below', 'cd-too-many-dependencies', 'cd-going-out', 'cd-shared-state', 'cd-stand-in-unjoined'])
    expect(new Set(rules.map((rule) => rule.id)).size).toBe(rules.length)
    for (const rule of rules) expect(rule.inside, rule.id).toBe(true)
  })

  it('has the five blocks of the inside of one program, and no others', () => {
    expect(types()).toEqual(['component', 'interface', 'adapter', 'domainModel', 'inMemoryState'])
    expect((manifest.palette ?? []).map((entry) => [entry.type, entry.label])).toEqual([
      ['component', 'Component'],
      ['interface', 'Interface'],
      ['adapter', 'Adapter'],
      ['domainModel', 'Domain model'],
      ['inMemoryState', 'In-memory state'],
    ])
  })

  it('gives every block an icon the canvas knows how to draw, a colour of its own, and the tag that says it runs in one process', () => {
    for (const entry of manifest.palette ?? []) {
      expect(icons[entry.icon ?? ''], entry.type).toBeDefined()
      expect(entry.colour).toMatch(/^#[0-9A-F]{6}$/i)
      expect(entry.description, entry.type).not.toBe('')
      expect(entry.tags, entry.type).toEqual(['in-process'])
    }
    const colours = (manifest.palette ?? []).map((entry) => entry.colour)
    expect(new Set(colours).size).toBe(colours.length)
  })

  it('makes no block a kind of a core block and gives none a property, so no rule of the core pack asks about one', () => {
    for (const entry of manifest.palette ?? []) {
      expect(entry.extends, entry.type).toBeUndefined()
      expect(entry.props, entry.type).toEqual([])
      expect(entry.defaults, entry.type).toEqual({})
    }
    expect(defaultProps(packs, 'component')).toEqual({})

    // The five, joined as a program is, with a timeout set on one line as a file from somewhere else might have it.
    const inside = model(
      [block('ui', 'component'), block('loop', 'component'), block('gate', 'interface'), block('git', 'adapter'), block('world', 'domainModel'), block('cache', 'inMemoryState')],
      [edge('ui', 'loop'), edge('loop', 'gate', { interaction: 'implements' }), edge('loop', 'git', { timeoutMs: 500 }), edge('loop', 'world', { interaction: 'depends' }), edge('loop', 'cache', { interaction: 'read-write' })],
    )
    expect(runRules(inside, packs)).toEqual([])
  })

  it('is found by what a person would type', () => {
    for (const [word, type] of [
      ['component', 'component'],
      ['module', 'component'],
      ['interface', 'interface'],
      ['adapter', 'adapter'],
      ['domain', 'domainModel'],
      ['state', 'inMemoryState'],
      ['memory', 'inMemoryState'],
    ] as const) {
      expect(searchPalette(packs, word).map((entry) => entry.type), word).toContain(type)
    }
  })
})

describe('what the pack offers for drawing', () => {
  it('offers four layers as bands across the canvas, the presentation first and the infrastructure last', () => {
    expect(manifest.layers?.map((layer) => [layer.id, layer.name, layer.order, layer.orientation])).toEqual([
      ['presentation', 'Presentation', 0, 'row'],
      ['application', 'Application', 1, 'row'],
      ['domain', 'Domain', 2, 'row'],
      ['infrastructure', 'Infrastructure', 3, 'row'],
    ])
  })

  it('suggests what comes after a component, the likeliest first, and says what the new line does', () => {
    const next = suggestionsFor(packs, 'component')

    expect(next.map((suggestion) => [suggestion.type, suggestion.interaction])).toEqual([
      ['interface', 'implements'],
      ['adapter', 'depends'],
      ['domainModel', 'depends'],
      ['inMemoryState', 'read-write'],
      ['component', 'depends'],
    ])
    expect(next.every((suggestion) => suggestion.reasons.every((reason) => reason.length <= 45))).toBe(true)
  })

  it('suggests after an adapter what it reaches for the program, and nothing after the rest', () => {
    expect(suggestionsFor(packs, 'adapter').map((suggestion) => suggestion.type)).toEqual(['database', 'externalSystem', 'queue'])
    for (const type of ['interface', 'domainModel', 'inMemoryState']) expect(suggestionsFor(packs, type), type).toEqual([])
  })
})

describe('a line inside one process', () => {
  it('is offered only what it does, whatever it says, and a line out of the program is offered everything', () => {
    const inside = model([block('loop', 'component'), block('git', 'adapter'), block('db', 'database')], [edge('loop', 'git', { timeoutMs: 500 }), edge('git', 'db')])

    expect(offered(inside, 0)).toEqual(['interaction'])
    expect(offered(inside, 1)).toContain('timeoutMs')
  })
})
