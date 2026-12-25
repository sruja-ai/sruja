import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { MAX_RESOURCE_FILE_BYTES } from '../../src/io/resources/resourceFile.ts'

/** The most one diagram file may be: an input past this is refused before it is read into memory. */
export const MAX_FILE_BYTES = MAX_RESOURCE_FILE_BYTES

/** A command could not run: a usage error, or input that is unreadable, oversized or not a diagram. */
export class InputError extends Error {
  readonly lines: readonly string[]

  readonly format?: 'json' | 'utf8'

  constructor(message: string | readonly string[], format?: 'json' | 'utf8') {
    const lines = typeof message === 'string' ? [message] : message
    super(lines.join('\n'))
    this.lines = lines
    this.format = format
  }
}

export type SourceFile = {
  path: string
  /** The exact bytes read, so a preview can be checked against them again. */
  bytes: Uint8Array
  /** `sha256:` and the lowercase hex of those bytes. */
  revision: string
}

/** The revision a set of source bytes is known by, separate from any operation's own format version. */
export function revisionOf(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

/**
 * Reads one file a person named, refusing anything that is not a regular file or is larger than
 * the cap. Throws InputError with a reason that names the file.
 */
export async function readSourceFile(path: string): Promise<SourceFile> {
  let stats
  try {
    stats = await stat(path)
  } catch {
    throw new InputError(`${path}: cannot be read`)
  }
  if (!stats.isFile()) throw new InputError(`${path}: is not a file`)
  if (stats.size > MAX_FILE_BYTES) throw new InputError(`${path}: is ${stats.size} bytes, over the ${MAX_FILE_BYTES}-byte limit`)
  const bytes = await readFile(path)
  // The size can change between the check and the read, so the bytes themselves are held to the cap too.
  if (bytes.byteLength > MAX_FILE_BYTES) throw new InputError(`${path}: is over the ${MAX_FILE_BYTES}-byte limit`)
  return { path, bytes, revision: revisionOf(bytes) }
}

/** The text of a source file, refusing bytes that are not UTF-8. */
export function textOf(file: SourceFile): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file.bytes)
  } catch {
    throw new InputError(`${file.path}: is not UTF-8 text`, 'utf8')
  }
}
