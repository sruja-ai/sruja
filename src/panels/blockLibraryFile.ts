import { downloadBlob, fileStem } from '../io/importExport.ts'
import { blockLibraryOf, parseBlockLibrary } from '../model/blockLibrary.ts'
import type { BlockLibraryDetails, BlockLibraryResult } from '../model/blockLibrary.ts'
import { versionTakenProblem } from '../model/savedLibrary.ts'
import type { Model } from '../model/types.ts'

/** The largest library file that is read. Twenty block types take a few kilobytes. */
const MAX_LIBRARY_BYTES = 1024 * 1024

const refused = (problem: string): BlockLibraryResult => ({ ok: false, errors: [problem] })

/** Reads a library from a file the person chose. Returns the problems when it cannot be read or used. */
export async function readBlockLibraryFile(file: File): Promise<BlockLibraryResult> {
  if (file.size > MAX_LIBRARY_BYTES) return refused('The file is larger than 1 MB, so it was not read.')
  let text: string
  try {
    text = await file.text()
  } catch {
    return refused('The file could not be read. Choose it again.')
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return refused('The file is not valid JSON.')
  }
  return checkedOnceLoaded(() => parseBlockLibrary(data))
}

/** Downloads the block types of a diagram as a library. Returns the problems when they do not make one, or null once it is offered. */
export async function saveBlockLibrary(model: Model, details: BlockLibraryDetails): Promise<string[] | null> {
  const versionTaken = versionTakenProblem(model, details)
  if (versionTaken) return [versionTaken]
  const result = await checkedOnceLoaded(() => blockLibraryOf(model, details))
  if (!result.ok) return result.errors
  downloadBlob(new Blob([`${JSON.stringify(result.library, null, 2)}\n`], { type: 'application/json' }), `${fileStem(`${details.id}-${details.version.replaceAll('.', '-')}`)}.json`)
  return null
}

/** Runs a check whose validator is fetched on first use, and reports a fetch that did not work as a problem. */
async function checkedOnceLoaded(check: () => Promise<BlockLibraryResult>): Promise<BlockLibraryResult> {
  try {
    return await check()
  } catch {
    return refused('The library could not be checked. Check your connection and try again.')
  }
}
