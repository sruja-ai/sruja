import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RESOURCE_INVENTORY_FORMAT } from '../../src/io/resources/resourceInventory.ts'
import { parseResourceMapping, RESOURCE_MAPPING_FORMAT } from '../../src/io/resources/resourceMapping.ts'
import { parseModel } from '../../src/model/validate.ts'
import { core } from '../../src/packs/core/manifest.ts'
import { createRegistry, packsFor } from '../../src/packs/registry.ts'
import { compareBrowserResources, parseBrowserInventory, readBrowserResourceFile } from '../../src/panels/compareResourcesFiles.ts'
import { runCli } from './run.ts'

const SECRET = 'sensitive-test-value-3476'
const UNLISTED = 'unlisted-test-value-6571'
const CONTROL = '\u009b\u202e\u2028'
const mapping = { schemaVersion: RESOURCE_MAPPING_FORMAT, id: 'acme', name: 'Acme', version: '1', resources: [{
  resource: 'acme/ledger', block: 'customLedger', fields: [{ from: 'tierName', to: 'tier', values: { premium: 'gold' } }, { from: 'key', to: 'backups' }],
}] }
const inventory = { schemaVersion: RESOURCE_INVENTORY_FORMAT, source: `registry${CONTROL}`, environment: 'production', observedAt: '2001-12-01T09:00:00Z', resources: [{
  id: ` ledger/007${CONTROL} `, type: 'acme/ledger', name: 'Orders Ledger', attributes: { tierName: 'premium', key: SECRET, other: UNLISTED }, sensitive: ['key'],
}] }
const diagram = {
  version: 1, blocks: [{
    type: 'customLedger', label: 'Ledger', colour: '#018875', category: 'Acme', extends: 'database',
    defaults: { tier: 'silver' }, props: [{ key: 'tier', label: 'Tier', type: 'text' }],
  }],
  nodes: [
    { id: 'orders', type: 'customLedger', name: 'Orders Ledger', props: {} },
    { id: 'billing', type: 'customLedger', name: 'Billing Ledger', props: {} },
  ],
  edges: [],
}

async function run(...args: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(['resources', ...args], { out: (line) => out.push(line), err: (line) => err.push(line) })
  return { code, stdout: out.join('\n'), stderr: err.join('\n') }
}

describe('sruja resources', () => {
  let dir: string
  const at = (name: string) => join(dir, name)
  const save = (name: string, data: unknown) => writeFile(at(name), JSON.stringify(data))
  const compare = (...options: string[]) => run(at('mapping.json'), at('inventory.json'), at('diagram.json'), ...options)

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-resources-'))
    await Promise.all([save('mapping.json', mapping), save('inventory.json', inventory), save('diagram.json', diagram)])
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('checks a mapping without needing the custom block definition', async () => {
    expect(await run(at('mapping.json'))).toEqual({ code: 0, stdout: 'Acme 1 (acme): 1 resource type', stderr: '' })
    const { code, stdout } = await run('--json', at('mapping.json'))
    expect(code).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ mapping: { id: 'acme', name: 'Acme', version: '1' }, types: [{ resource: 'acme/ledger', block: 'customLedger' }] })
  })

  it('says when the result is too large to print, and prints one just under the limit', async () => {
    const keys = ['a', 'b', 'c', 'd', 'e']
    const [block] = diagram.blocks
    const saveMany = async (count: number) => {
      const names = Array.from({ length: count }, (_, n) => `r${n}`)
      await Promise.all([
        save('mapping-many.json', { ...mapping, resources: [{ resource: 'acme/ledger', block: 'customLedger', fields: keys.map((to) => ({ from: 'tierName', to, values: { x: '\u0001'.repeat(4096) } })) }] }),
        save('inventory-many.json', { ...inventory, resources: names.map((name) => ({ id: name, type: 'acme/ledger', name, attributes: { tierName: 'x' } })) }),
        save('diagram-many.json', { ...diagram, blocks: [{ ...block, defaults: {}, props: keys.map((key) => ({ key, label: key, type: 'text' })) }], nodes: names.map((name) => ({ id: name, type: 'customLedger', name, props: {} })) }),
      ])
    }
    const compareMany = (...options: string[]) => run(at('mapping-many.json'), at('inventory-many.json'), at('diagram-many.json'), ...options)
    await saveMany(1000)
    for (const options of [[], ['--json']]) {
      expect(await compareMany(...options)).toEqual({ code: 2, stdout: '', stderr: 'resources: the result is too large to print. Compare fewer resources or map fewer attributes.' })
    }

    // Every resource names each of the attributes it hides, under an id that escaping makes longer.
    const hidden = inventory.resources[0]!
    await save('mapping-many.json', { ...mapping, resources: [{ resource: 'acme/ledger', block: 'customLedger', fields: Array.from({ length: 64 }, (_, n) => ({ from: 'key', to: `unknown${n}` })) }] })
    await save('inventory-many.json', { ...inventory, resources: Array.from({ length: 1100 }, (_, n) => ({ ...hidden, id: `${'\u009b'.repeat(300)}${n}` })) })
    expect(await compareMany()).toEqual({ code: 2, stdout: '', stderr: 'resources: the result is too large to print. Compare fewer resources or map fewer attributes.' })

    await saveMany(900)
    const { code, stdout } = await compareMany('--json')
    expect(code).toBe(0)
    expect(JSON.parse(stdout).proposed).toHaveLength(900)
  }, 20_000)

  it('compares local files in both formats, preserves IDs, and writes nothing', async () => {
    const paths = ['mapping.json', 'inventory.json', 'diagram.json']
    const before = await Promise.all(paths.map((file) => readFile(at(file), 'utf8')))
    const text = await compare()
    const json = await compare('--json', '--max-age-days', '0')
    expect(text.code, text.stderr).toBe(0)
    expect(json.code, json.stderr).toBe(0)
    expect(text.stderr + json.stderr).toBe('')
    expect(text.stdout).toContain('The observation is older than 30 days.')
    expect(text.stdout).toContain('"tier" differs: diagram "silver", inventory "gold"')
    expect(text.stdout).toContain('Unknown from partial inventory "Billing Ledger"')
    expect(text.stdout).toContain('attribute "key" as sensitive')
    expect(JSON.parse(json.stdout)).toMatchObject({
      inventory: { source: inventory.source, complete: false }, freshness: { status: 'old', maxAgeDays: 0 },
      proposed: [{ resource: { id: inventory.resources[0]!.id }, block: { id: 'orders' }, properties: [{ property: 'tier', status: 'different', inventory: 'gold' }] }],
      unknown: [{ block: { id: 'billing' } }], mappingProblems: [{ kind: 'sensitiveAttribute', attribute: 'key' }],
    })
    expect(text.stdout + json.stdout).not.toMatch(new RegExp(`${SECRET}|${UNLISTED}|[\u009b\u202e\u2028]|\\bdeleted\\b`))
    expect(await Promise.all(paths.map((file) => readFile(at(file), 'utf8')))).toEqual(before)
  })

  it('returns the same comparison data from browser files and CLI JSON', async () => {
    const mappingFile = new File([await readFile(at('mapping.json'), 'utf8')], 'mapping.json')
    const inventoryFile = new File([await readFile(at('inventory.json'), 'utf8')], 'inventory.json')
    const [browserMapping, browserInventory, drawing, cli] = await Promise.all([
      readBrowserResourceFile(mappingFile, parseResourceMapping),
      readBrowserResourceFile(inventoryFile, parseBrowserInventory),
      parseModel(JSON.parse(await readFile(at('diagram.json'), 'utf8')), [core]),
      compare('--json'),
    ])
    expect(cli.code, cli.stderr).toBe(0)
    if (!browserMapping.ok || !browserInventory.ok || !drawing.ok) throw new Error('Browser input could not be read')
    expect(browserInventory.value.resources[0]?.attributes).not.toHaveProperty('key')
    const { diagram: _path, revision: _revision, ...expected } = JSON.parse(cli.stdout)
    expect(compareBrowserResources(drawing.model, packsFor(drawing.model, createRegistry([])), browserMapping.value, browserInventory.value)).toEqual({ report: expected })
  })

  it('reads confirmations from the diagram, keeps renames matched, and only uses the matching scope', async () => {
    const observed = inventory.resources[0]!
    const confirmation = { source: inventory.source, environment: inventory.environment, resourceId: observed.id,
      block: 'orders', name: 'Previous resource name', observedAt: inventory.observedAt }
    await save('confirmed.json', { ...diagram, resourceMatches: [confirmation], nodes: [
      { ...diagram.nodes[0], name: 'Renamed block' }, diagram.nodes[1],
    ] })
    const compareSaved = (name: string) => run('--json', at('mapping.json'), at(name), at('confirmed.json'))
    const current = await compareSaved('inventory.json')
    expect(current.code, current.stderr).toBe(0)
    expect(JSON.parse(current.stdout)).toMatchObject({
      matched: [{ resource: { id: observed.id }, block: { id: 'orders', name: 'Renamed block' },
        nameChange: { from: 'Previous resource name', to: observed.name },
        properties: [{ property: 'tier', status: 'different', inventory: 'gold' }] }],
      proposed: [],
    })
    expect(await compareSaved('inventory.json')).toEqual(current)

    await save('staging.json', { ...inventory, environment: 'staging', resources: [{ ...observed, name: 'Renamed block' }] })
    const staging = await compareSaved('staging.json')
    expect(staging.code, staging.stderr).toBe(0)
    expect(JSON.parse(staging.stdout)).toMatchObject({ matched: [], proposed: [{ block: { id: 'orders' } }] })

    await save('older.json', { ...inventory, observedAt: '2001-11-01T09:00:00Z' })
    const older = await compareSaved('older.json')
    expect(older.code, older.stderr).toBe(0)
    expect(JSON.parse(older.stdout)).toMatchObject({
      freshness: { status: 'olderThanConfirmed', confirmedObservedAt: inventory.observedAt },
    })
  })

  it('reports duplicate confirmations without choosing either one, even when they are identical', async () => {
    const confirmation = { source: inventory.source, environment: inventory.environment, resourceId: inventory.resources[0]!.id,
      block: 'orders', name: inventory.resources[0]!.name, observedAt: inventory.observedAt }
    await save('duplicates.json', { ...diagram, resourceMatches: [confirmation, confirmation, null] })
    const result = await run('--json', at('mapping.json'), at('inventory.json'), at('duplicates.json'))
    expect(result.code, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      matched: [], proposed: [],
      bindingProblems: [{ resourceId: confirmation.resourceId, kind: 'conflictingBindings', blocks: ['orders'] }],
      warnings: expect.arrayContaining([expect.stringContaining('conflicting confirmations'), expect.stringContaining('resourceMatches[2]')]),
    })
  })

  it('reports missing provider packs and all bad diagram references as unusable input', async () => {
    await save('missing-pack.json', { ...diagram, packs: [{ id: 'company-provider', version: '1' }] })
    const missing = await run(at('mapping.json'), at('inventory.json'), at('missing-pack.json'))
    expect(missing).toMatchObject({ code: 2, stdout: '', stderr: expect.stringContaining('company-provider') })
    await save('bad-references.json', { ...mapping, resources: [
      { resource: 'made-up-kind', block: 'missing-provider-block' },
      { ...mapping.resources[0], fields: [{ from: 'missingKey', to: 'missingProperty' }, { from: 'tierName', to: 'tier', values: { premium: 5 } }] },
    ] })
    const invalid = await run('--json', at('bad-references.json'), at('inventory.json'), at('diagram.json'))
    expect(invalid).toMatchObject({ code: 2, stdout: '' })
    expect(invalid.stderr.split('\n')).toEqual([
      expect.stringContaining('unknown property "missingProperty"'), expect.stringContaining('property "tier"'), expect.stringContaining('missing-provider-block'),
    ])
  })

  it('refuses invalid files without quoting inventory values in diagnostics', async () => {
    const badJSON = `{"attributes":{"private":"${SECRET}","unused":"${UNLISTED}"!}}`
    await writeFile(at('bad-json.json'), badJSON)
    const syntax = await run(at('mapping.json'), at('bad-json.json'), at('diagram.json'), '--json')
    expect(syntax).toEqual({ code: 2, stdout: '', stderr: `${at('bad-json.json')}: is not JSON` })
    await save('bad-shape.json', { ...inventory, complete: UNLISTED, resources: [{ ...inventory.resources[0], id: '', attributes: { key: SECRET.repeat(300) } }] })
    const invalid = await run(at('mapping.json'), at('bad-shape.json'), at('diagram.json'), '--json')
    expect(invalid).toMatchObject({ code: 2, stdout: '' })
    expect(invalid.stderr.split('\n')).toEqual([expect.stringContaining('complete:'), expect.stringContaining('resources[0].id:'), expect.stringContaining('resources[0].attributes[0]:')])
    expect(invalid.stderr).not.toMatch(new RegExp(`${SECRET}|${UNLISTED}`))
  })

  it('escapes controls in paths and errors, and treats an address as a local path', async () => {
    const malformedName = `malformed${CONTROL}.json`
    await save(malformedName, { ...mapping, extra: false, version: '' })
    const report = await run(at(malformedName))
    expect(report).toMatchObject({ code: 2, stdout: '' })
    expect(report.stderr.split('\n')).toHaveLength(2)
    expect(report.stderr).toContain('malformed\\u009b\\u202e\\u2028.json')
    expect(report.stderr).not.toMatch(/[\u009b\u202e\u2028]/)
    expect(await run('https://registry.invalid/mapping.json')).toMatchObject({ code: 2, stderr: expect.stringContaining('cannot be read') })
  })

  it.each([[], ['map', 'inventory'], ['map', 'inventory', 'diagram', 'extra'], ['--max-age-days'], ['--max-age-days', '1.5'], ['--max-age-days', '-1'], ['--other']])('refuses invalid usage %j', async (...args) => {
    expect(await run(...args)).toMatchObject({ code: 2, stdout: '' })
  })
})
