import { DEFAULT_MAX_AGE_DAYS } from '../../src/io/resources/matchResources.ts'
import { compareResourceInventory, resourceMappingSummary, resourceReportFits, RESOURCE_REPORT_SIZE_GUIDANCE } from '../../src/io/resources/resourceComparison.ts'
import { parseResourceText } from '../../src/io/resources/resourceFile.ts'
import { parseResourceInventory } from '../../src/io/resources/resourceInventory.ts'
import type { ResourceFileResult } from '../../src/io/resources/resourceFile.ts'
import { resourceLineText, resourceMatchLines } from '../../src/io/resources/resourceMatchLines.ts'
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
  const result = parseResourceText(textOf(file), parse)
  if (!result.ok) throw new InputError(printable(result.errors.map((problem) => `${path}: ${problem}`)))
  return result.value
}

const oversizedReport = `resources: the result is too large to print. ${RESOURCE_REPORT_SIZE_GUIDANCE}`

/** Returns the data as it is, or throws when it holds too much text to print. */
function printable<T>(data: T): T {
  if (!resourceReportFits(data)) throw new InputError(oversizedReport)
  return data
}

function writeReport(io: Io, json: boolean, data: object, linesOf: () => string[]): void {
  if (json) io.out(resourceLineText(JSON.stringify(data, null, 2), true))
  else for (const line of linesOf()) io.out(resourceLineText(line))
}

type ResourceComparePaths = { mappingPath: string; inventoryPath: string; diagramPath: string }

/** Compares the same files for the CLI and MCP, and throws when the result is too large to give back. MCP supplies the reader for its granted directories. */
export async function compareResourceFiles(
  { mappingPath, inventoryPath, diagramPath }: ResourceComparePaths, maxAgeDays: number, registry: Registry,
  readFile = readSourceFile,
) {
  const mapping = readResourceFile(await readFile(mappingPath), parseResourceMapping)
  const inventory = readResourceFile(await readFile(inventoryPath), parseResourceInventory)
  const file = await readFile(diagramPath)
  const { model, packs, resourceMatchIssues } = await readDiagramSource(file, registry)
  const comparison = compareResourceInventory({ model, packs, mapping, inventory, maxAgeDays, savedIssues: resourceMatchIssues })
  if (comparison.kind === 'oversized') throw new InputError(oversizedReport)
  if (comparison.kind === 'mapping') throw new InputError(comparison.errors.map((error) => `${mappingPath}: ${error}`))
  const { mapping: about, ...report } = comparison.report
  return printable({ mapping: about, diagram: diagramPath, revision: file.revision, ...report })
}

/** Checks a local mapping and optionally compares an inventory with one diagram. */
export async function resourcesCommand(args: readonly string[], io: Io, registry: Registry): Promise<number> {
  try {
    const { json, maxAgeDays, mappingPath, inventoryPath, diagramPath } = resourceArgs(args)
    if (inventoryPath === undefined || diagramPath === undefined) {
      const mapping = readResourceFile(await readSourceFile(mappingPath), parseResourceMapping)
      const types = mapping.resources.map(({ resource, block }) => ({ resource, block }))
      writeReport(io, json, printable({ mapping: resourceMappingSummary(mapping), types }), () => [`${mapping.name} ${mapping.version} (${mapping.id}): ${plural(types.length, 'resource type')}`])
      return 0
    }

    const report = await compareResourceFiles({ mappingPath, inventoryPath, diagramPath }, maxAgeDays, registry)
    writeReport(io, json, report, () => [...(report.warnings ?? []).map((warning) => `Warning: ${warning}`), ...resourceMatchLines(report, report.inventory)])
    return 0
  } catch (error) {
    const lines = error instanceof InputError ? error.lines : ['resources: could not read or compare the files']
    io.err(lines.map((line) => resourceLineText(line)).join('\n'))
    return 2
  }
}
