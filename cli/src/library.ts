import { parseBlockLibrary } from '../../src/model/blockLibrary.ts'
import type { BlockLibrary } from '../../src/model/blockLibrary.ts'
import { blockLibraryPlanLines, planBlockLibrary } from '../../src/model/blockLibraryPlan.ts'
import { plural } from '../../src/model/summary.ts'
import type { Registry } from '../../src/packs/registry.ts'
import { InputError, readSourceFile, textOf } from './readInput.ts'
import { reviewSource } from './review.ts'

export type LibraryReport = { lines: string[]; data: Record<string, unknown>; canBeAdded: boolean }

/** Reads a block library file. Throws InputError with a line for each problem. */
async function readLibrary(path: string): Promise<BlockLibrary> {
  const text = textOf(await readSourceFile(path))
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new InputError(`${path}: is not JSON`)
  }
  const result = await parseBlockLibrary(parsed)
  if (!result.ok) throw new InputError(result.errors.map((problem) => `${path}: ${problem}`).join('\n'))
  return result.library
}

/** Checks a block library and, when a diagram is named, previews adding it. Neither file is written. Throws InputError when a file cannot be used. */
export async function libraryReport(libraryPath: string, diagramPath: string | undefined, registry: Registry): Promise<LibraryReport> {
  const library = await readLibrary(libraryPath)
  const about = { library: { id: library.id, name: library.name, version: library.version } }
  const title = `${library.name} ${library.version} (${library.id})`
  if (diagramPath === undefined) {
    return {
      lines: [`${title}: ${plural(library.blocks.length, 'block type')}`],
      data: { ...about, types: library.blocks.map((entry) => entry.type) },
      canBeAdded: true,
    }
  }

  const { model, packs } = await reviewSource(await readSourceFile(diagramPath), registry)
  const plan = planBlockLibrary(model, library, packs)
  const lines = blockLibraryPlanLines(plan)
  const { changes, notInLibrary, versionsHere, problem, upToDate } = plan
  return {
    lines: [`${title} → ${diagramPath}`, ...lines.map((line) => `  ${line}`)],
    data: { ...about, diagram: diagramPath, changes, notInLibrary, versionsHere, problem, upToDate, lines },
    canBeAdded: problem === null,
  }
}
