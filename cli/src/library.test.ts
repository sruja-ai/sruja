import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { blockLibraryPlanLines, planBlockLibrary } from '../../src/model/blockLibraryPlan.ts'
import type { BlockLibrary } from '../../src/model/blockLibrary.ts'
import { core } from '../../src/packs/core/manifest.ts'
import { model } from '../../src/testing/fixtures.ts'
import { runCli } from './run.ts'

const library: BlockLibrary = { schemaVersion: 1, id: 'acme', name: 'Acme', version: '1.0.0', blocks: [{ type: 'payments', label: 'Payments', colour: '#4F6BED', category: 'Acme', extends: 'service' }] }
const diagram = model([])
const conflicting = { ...diagram, blocks: [{ ...library.blocks[0]!, colour: '#000000' }] }

describe('sruja library', () => {
  let dir = ''
  const at = (name: string) => join(dir, name)
  const run = async (...args: string[]) => {
    const out: string[] = []
    const err: string[] = []
    return { code: await runCli(['library', ...args], { out: (line) => out.push(line), err: (line) => err.push(line) }), out, err }
  }

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sruja-library-'))
    const twice = { ...diagram, blocks: [...conflicting.blocks, ...library.blocks] }
    const files = { library, twice, diagram, conflicting, newer: { ...library, schemaVersion: 2 }, unsourced: { ...diagram, blocks: library.blocks, blockSources: { payments: { library: 'acme', name: 'Acme', checksum: '0-1' } } } }
    for (const [name, value] of Object.entries(files)) await writeFile(at(`${name}.json`), JSON.stringify(value))
  })
  afterAll(() => rm(dir, { recursive: true }))

  it('checks a library on its own', async () => {
    expect(await run(at('library.json'))).toEqual({ code: 0, out: ['Acme 1.0.0 (acme): 1 block type'], err: [] })
    expect(await run(at('newer.json'))).toMatchObject({ code: 2, err: [expect.stringContaining('schemaVersion: is 2')] })
  })

  it('previews with the lines the browser shows, and writes nothing', async () => {
    const before = await readFile(at('diagram.json'), 'utf8')
    const { code, out } = await run(at('library.json'), at('diagram.json'))

    expect(code).toBe(0)
    expect(out.slice(1).map((line) => line.trim())).toEqual(blockLibraryPlanLines(planBlockLibrary(diagram, library, [core])))
    expect(await readFile(at('diagram.json'), 'utf8')).toBe(before)
  })

  it('exits 1 when the library cannot be added, and says so in JSON too', async () => {
    const { code, out } = await run('--json', at('library.json'), at('conflicting.json'))
    expect(code).toBe(1)
    expect(await run(at('library.json'), at('twice.json'))).toMatchObject({ code: 1 })
    expect(JSON.parse(out.join('\n'))).toMatchObject({ library: { version: '1.0.0' }, changes: [{ status: 'conflict' }], problem: expect.stringContaining('in conflict') })
  })

  it('names a source in the diagram that it cannot read', async () => {
    expect(await run(at('library.json'), at('unsourced.json'))).toMatchObject({ code: 2, err: [expect.stringContaining('blockSources.payments: has no text for "version"')] })
  })

  it('asks for a file when none is named', async () => {
    expect(await run()).toMatchObject({ code: 2, err: [expect.stringContaining('name a block library file')] })
  })
})
