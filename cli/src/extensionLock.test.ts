import { Ajv2020 } from 'ajv/dist/2020.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parseDrawing } from '../../src/io/parseDrawing.ts'
import { parseResourceMapping } from '../../src/io/resources/resourceMapping.ts'
import { resolveResourceTypes, type MappingProblem } from '../../src/io/resources/resourceProperties.ts'
import { parseBlockLibrary } from '../../src/model/blockLibrary.ts'
import { planBlockLibrary } from '../../src/model/blockLibraryPlan.ts'
import { packRegistry, packsOfModel } from '../../src/packs/appRegistry.ts'
import { controlProblems } from '../../src/rules/policyControl.ts'
import { parsePolicy } from '../../src/rules/policyFormat.ts'

const read = (file: string) => readFileSync(new URL('../../' + file, import.meta.url))
const example = 'docs/examples/team-archive/'
const files = ['diagram.json', 'library-1.0.0.json', 'mapping.json', 'policy-access-review.json', 'policy-recovery-readiness.json']
const validate = () => new Ajv2020().compile(JSON.parse(read('docs/spec/extension-lock.schema.json').toString()))
const lock = () => JSON.parse(read('docs/examples/team-archive.lock.json').toString())
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

it('checks the locked inputs from the approved fixture list, never a path supplied by the lock', async () => {
  const manifest = lock()
  const valid = validate()
  expect(valid(manifest), JSON.stringify(valid.errors)).toBe(true)
  const pins = [manifest.diagram, manifest.library, manifest.mapping, ...manifest.profiles]
  expect(new Set(pins.map(pin => pin.file)).size).toBe(pins.length)
  expect(new Set(manifest.profiles.map((pin: { id: string }) => pin.id)).size).toBe(manifest.profiles.length)
  const inputs = files.map(file => {
    const bytes = read(example + file)
    const data = JSON.parse(bytes.toString())
    return { file, data, sha256: digest(bytes) }
  })
  const [diagram, library, mapping, ...profiles] = inputs
  expect(manifest.diagram).toEqual({ file: diagram!.file, version: diagram!.data.version, sha256: diagram!.sha256 })
  const pin = ({ file, data, sha256 }: typeof inputs[number]) => ({ file, id: data.id, version: data.version, sha256 })
  expect(manifest.library).toEqual(pin(library!))
  expect(manifest.mapping).toEqual(pin(mapping!))
  expect(manifest.profiles).toEqual(profiles.map(pin))
  expect(manifest.maintainer).toBe(library!.data.maintainer)
  expect(manifest.id).toBe(library!.data.id)
  expect(manifest.core.sha256).toBe(digest(read('src/packs/core/manifest.ts')))
  expect(diagram!.data.packs).toEqual([{ id: manifest.core.id, version: manifest.core.version }])
  const opened = await parseDrawing(JSON.stringify(diagram!.data), packRegistry)
  const lib = await parseBlockLibrary(library!.data)
  const map = parseResourceMapping(mapping!.data)
  if (!opened.ok || !lib.ok || !map.ok) throw Error('An extension input could not be read')
  expect(opened.warnings).toEqual([])
  const packs = packsOfModel(opened.model)
  expect(planBlockLibrary(opened.model, lib.library, packs).upToDate).toBe(true)
  const problems: MappingProblem[] = []
  resolveResourceTypes(map.value, packs, problems)
  expect(problems).toEqual([])
  expect(opened.model.policies).toEqual(profiles.map(item => item.data))
  for (const { data } of profiles) {
    expect(parsePolicy(data).ok).toBe(true)
    expect(controlProblems(data)).toEqual([])
  }
})

it('rejects unsupported formats, unsafe paths, executable fields and incomplete pins', () => {
  const valid = validate()
  const base = lock()
  for (const file of ['../file.json', 'https://example.org/file.json', '/file.json', 'a\\file.json', 'file.json?query']) {
    expect(valid({ ...base, mapping: { ...base.mapping, file } })).toBe(false)
  }
  expect(valid({ ...base, schemaVersion: 2 })).toBe(false)
  expect(valid({ ...base, command: 'do nothing' })).toBe(false)
  expect(valid({ ...base, profiles: [base.profiles[0], base.profiles[0]] })).toBe(false)
  expect(valid({ ...base, library: { ...base.library, version: 'latest' } })).toBe(false)
  expect(valid({ ...base, core: { ...base.core, sha256: 'missing' } })).toBe(false)
})
