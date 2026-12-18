import { describe, expect, it } from 'vitest'
import { model, node, edge } from '../src/testing/fixtures.ts'
import { compareDiagramFiles, parseArgs, reportOf } from './compare-diagrams.ts'

const jsonOf = (value: unknown) => JSON.stringify(value)

const clean = () => jsonOf(model([{ ...node('svc1', 'service'), name: 'Orders API' }]))
const changed = () =>
  jsonOf(
    model([{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }], [edge('svc1', 'db1', { interaction: 'read-write' })]),
  )

describe('compare-diagrams (roadmap #177)', () => {
  it('compares two files and reads clean as nothing to tell', async () => {
    const result = await compareDiagramFiles(clean(), clean())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.summary).toContain('No architectural changes')
    expect(result.newFindingKeys).toEqual([])
  })

  it('names what changed, and which findings are new, without blocking anyone', async () => {
    const result = await compareDiagramFiles(clean(), changed())

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.summary).toContain('Orders DB')
    expect(result.newFindingKeys.length).toBeGreaterThan(0)
  })

  it('tells invalid input apart from findings, and says what is wrong', async () => {
    const broken = await compareDiagramFiles('{not json', clean())
    expect(broken.ok).toBe(false)
    if (broken.ok) return
    expect(broken.error).toContain('base')

    const notADiagram = await compareDiagramFiles(clean(), '{"version":2,"nodes":[]}')
    expect(notADiagram.ok).toBe(false)
    if (notADiagram.ok) return
    expect(notADiagram.error).toContain('head')
  })

  it('escapes what the drawing says, so untrusted names cannot inject into the summary', async () => {
    const hostile = jsonOf(model([{ ...node('svc1', 'service'), name: 'Orders <script> | x' }]))

    const result = await compareDiagramFiles(hostile, jsonOf(model([{ ...node('svc1', 'service'), name: 'Orders <script> | x', props: { instances: 3 } }])))

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.summary).toContain('\\<script\\>')
    expect(result.summary).not.toContain('<script>')
  })

  it('parses the flags the command takes', () => {
    const parsed = parseArgs(['--base', 'a.json', '--head', 'b.json', '--fail-on', 'core-db-no-backup:db1', '--output', 'summary.md'])
    expect(parsed).toEqual({ base: 'a.json', head: 'b.json', failOn: ['core-db-no-backup:db1'], unknowns: [], output: 'summary.md' })
    expect(parseArgs(['--base', 'a.json', '--head', 'b.json']).failOn).toEqual([])
  })
})

describe('the report the command prints (whole-branch review)', () => {
  it('escapes the finding keys, so a block id from the file cannot inject Markdown', async () => {
    const hostile = jsonOf(model([{ ...node('svc [x](javascript:alert(1))', 'service'), name: 'Odd' }, { ...node('db [y](#)', 'database'), name: 'Kept' }]))
    const quiet = jsonOf(model([{ ...node('svc [x](javascript:alert(1))', 'service'), name: 'Odd' }]))

    const result = await compareDiagramFiles(quiet, hostile)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    // The keys travel as data; what is printed escapes them.
    const printed = reportOf(result, [])
    expect(printed).not.toContain('[y](#)')
    expect(printed).toContain('\\[y\\]')
  })
})

describe('flags the command does not know (whole-PR review)', () => {
  it('names what it did not understand, instead of dropping it without a word', () => {
    const parsed = parseArgs(['--base', 'a.json', '--head', 'b.json', '--faill-on', 'x'])
    expect(parsed.unknowns).toEqual(['--faill-on'])
    expect(parseArgs(['--base', 'a.json', '--head', 'b.json']).unknowns).toEqual([])
  })
})
