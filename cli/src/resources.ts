import { DEFAULT_MAX_AGE_DAYS, matchResources } from '../../src/io/resources/matchResources.ts'
import { parseResourceInventory } from '../../src/io/resources/resourceInventory.ts'
import type { ResourceMapping } from '../../src/io/resources/resourceMapping.ts'
import type { ResourceFileResult } from '../../src/io/resources/resourceFile.ts'
import { mappingProblemLine, resourceLineText, resourceMatchLines } from '../../src/io/resources/resourceMatchLines.ts'
import { parseResourceMapping } from '../../src/io/resources/resourceMapping.ts'
import { plural } from '../../src/model/summary.ts'
import type { Registry } from '../../src/packs/registry.ts'
import { InputError, readSourceFile, textOf } from './readInput.ts'
import type { SourceFile } from './readInput.ts'
import { readDiagramSource } from './review.ts'
import type { Io } from './run.ts'

function resourceArgs(args: readonly string[]) {
  let json = false
  let maxAgeDays = DEFAULT_MAX_AGE_DAYS
  const files: string[] = []
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]!
    if (arg === '--json') json = true
    else if (arg === '--max-age-days') {
      const days = args[++at]
      if (days === undefined || !/^\d+$/.test(days) || !Number.isSafeInteger(Number(days))) {
        throw new InputError('resources: --max-age-days needs a non-negative whole number')
      }
      maxAgeDays = Number(days)
    } else if (arg.startsWith('-')) throw new InputError(`resources: unknown option ${JSON.stringify(arg)}`)
    else files.push(arg)
  }
  const [mappingPath, inventoryPath, diagramPath] = files
  if (mappingPath === undefined || (files.length !== 1 && files.length !== 3)) {
    throw new InputError('resources: name a mapping file, or a mapping, inventory and diagram file')
  }
  return { json, maxAgeDays, mappingPath, inventoryPath, diagramPath }
}

function readResourceFile<T>(file: SourceFile, parse: (input: unknown) => ResourceFileResult<T>): T {
  const { path } = file
  const text = textOf(file)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    // A JSON exception can quote input near the syntax error, including an attribute value.
    throw new InputError(`${path}: is not JSON`)
  }
  const result = parse(parsed)
  if (!result.ok) throw new InputError(result.errors.map((problem) => `${path}: ${problem}`))
  return result.value
}

function writeReport(io: Io, json: boolean, data: object, lines: string[]): void {
  if (json) io.out(resourceLineText(JSON.stringify(data, null, 2), true))
  else for (const line of lines) io.out(resourceLineText(line))
}

type ResourceComparePaths = { mappingPath: string; inventoryPath: string; diagramPath: string }
const mappingAbout = ({ id, name, version }: ResourceMapping) => ({ id, name, version })

/** Reads the same files for the CLI and MCP. MCP supplies the reader for its granted directories. */
export async function compareResourceFiles(
  { mappingPath, inventoryPath, diagramPath }: ResourceComparePaths, maxAgeDays: number, registry: Registry,
  readFile = readSourceFile,
) {
  const mapping = readResourceFile(await readFile(mappingPath), parseResourceMapping)
  const inventory = readResourceFile(await readFile(inventoryPath), parseResourceInventory)
  const file = await readFile(diagramPath)
  const { model, packs, resourceMatchIssues } = await readDiagramSource(file, registry)
  const matches = matchResources({
    model, packs, mapping, inventory, bindings: model.resourceMatches ?? [], conflicts: resourceMatchIssues?.conflicts,
    now: Date.now(), maxAgeDays,
  })
  const { mappingProblems } = matches
  if (mappingProblems.some(({ kind }) => kind !== 'sensitiveAttribute' && kind !== 'invalidAttribute')) {
    throw new InputError(mappingProblems.map((problem) => `${mappingPath}: ${mappingProblemLine(problem)}`))
  }
  const { source, environment, observedAt, revision, complete } = inventory
  return {
    mapping: mappingAbout(mapping), diagram: diagramPath, revision: file.revision,
    inventory: { source, environment, observedAt, ...(revision === undefined ? {} : { revision }), complete: complete === true },
    ...matches,
    ...(resourceMatchIssues === undefined ? {} : { warnings: resourceMatchIssues.warnings }),
  }
}

/** Checks a local mapping and optionally compares an inventory with one diagram. */
export async function resourcesCommand(args: readonly string[], io: Io, registry: Registry): Promise<number> {
  try {
    const { json, maxAgeDays, mappingPath, inventoryPath, diagramPath } = resourceArgs(args)
    if (inventoryPath === undefined || diagramPath === undefined) {
      const mapping = readResourceFile(await readSourceFile(mappingPath), parseResourceMapping)
      const types = mapping.resources.map(({ resource, block }) => ({ resource, block }))
      writeReport(io, json, { mapping: mappingAbout(mapping), types }, [`${mapping.name} ${mapping.version} (${mapping.id}): ${plural(types.length, 'resource type')}`])
      return 0
    }

    const report = await compareResourceFiles({ mappingPath, inventoryPath, diagramPath }, maxAgeDays, registry)
    const lines = json ? [] : [...(report.warnings ?? []).map((warning) => `Warning: ${warning}`), ...resourceMatchLines(report, report.inventory)]
    writeReport(io, json, report, lines)
    return 0
  } catch (error) {
    const lines = error instanceof InputError ? error.lines : ['resources: could not read or compare the files']
    io.err(lines.map((line) => resourceLineText(line)).join('\n'))
    return 2
  }
}
