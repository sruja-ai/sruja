import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { access, open, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { parseDrawingValue } from '../../../src/io/parseDrawing.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import { drawingProblems } from '../../../src/io/drawingLimits.ts'
import { resolveAllowedFile } from '../mcp/paths.ts'
import type { GrantedRoot } from '../mcp/paths.ts'
import { InputError, MAX_FILE_BYTES, readSourceFile, revisionOf, textOf } from '../readInput.ts'

/*
 * The one diagram file the local link may read and save, which the command was started with. It is
 * held to the operator's grants on every read and save, the way an agent's request is (mcp/paths.ts):
 * the path is resolved again each time, so a link swapped in later cannot lead out, and a file that
 * is no longer where it was opened is not written over.
 */

/** The file as it was opened: the path the command was given, and where it really is. */
export type LinkedFile = { given: string; real: string; name: string }

/** Resolves the file the command named under the grants. Throws InputError when it is outside them, a link, or not a regular file. */
export async function linkedFileIn(requested: string, roots: readonly GrantedRoot[]): Promise<LinkedFile> {
  const real = await resolveAllowedFile(requested, roots)
  return { given: requested, real, name: basename(requested) }
}

/** The file's real path now. Throws InputError when it can no longer be reached under the grants, or is no longer the file that was opened. */
async function whereItIsNow(file: LinkedFile, roots: readonly GrantedRoot[]): Promise<string> {
  const real = await resolveAllowedFile(file.given, roots)
  if (real !== file.real) throw new InputError(`${file.given}: is no longer the file that was opened`)
  return real
}

export type FileRead = { text: string; revision: string }

/** Reads the whole file with the revision of its bytes. Throws InputError when it cannot be read under the grants. */
export async function readLinkedFile(file: LinkedFile, roots: readonly GrantedRoot[]): Promise<FileRead> {
  const source = await readSourceFile(await whereItIsNow(file, roots))
  return { text: textOf(source), revision: source.revision }
}

export type SaveProblem = 'conflict' | 'moved' | 'gone' | 'tooLarge' | 'unreadable' | 'failed'
export type SaveOutcome = { ok: true; revision: string } | { ok: false; problem: SaveProblem; reason: string }

/** The code Node gives a filesystem error with, as `ENOENT`, or undefined for anything else. */
const errCode = (error: unknown): unknown => (typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined)

/**
 * Why the editor could not open the file as it is, or null when it would open, or when the file
 * is blank: a blank file is a new one, which the editor opens as an empty diagram. Throws
 * InputError when the file cannot be read under the grants. The command asks this before it
 * serves anything, so nobody is left with an editor that cannot show its own file.
 */
export async function whyNotOpenable(file: LinkedFile, roots: readonly GrantedRoot[], registry: Registry): Promise<string | null> {
  const { text } = await readLinkedFile(file, roots)
  return text.trim() === '' ? null : unreadableProblem(text, registry)
}

/** Why the text is not a diagram the editor could open again, or null when it is one. */
async function unreadableProblem(text: string, registry: Registry): Promise<string | null> {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return 'the file is not JSON'
  }
  const problems = drawingProblems(parsed, 'A save')
  if (problems.length > 0) return problems[0]!
  const read = await parseDrawingValue(parsed, registry)
  return read.ok ? null : (read.errors[0] ?? 'the diagram cannot be read')
}

/**
 * Saves the diagram file from the editor's request, which carries the revision it opened the file
 * with. Refused, with the file left as it is, when the file changed on disk since, is no longer
 * reachable where it was opened, may not be written by this user, or the text is not a diagram the
 * reader opens. The new text is written to a temporary file beside the original and renamed over
 * it, so a crash leaves either the old file or the whole new one, never half of either. The file's
 * permissions are kept.
 */
export async function saveLinkedFile(file: LinkedFile, roots: readonly GrantedRoot[], body: { text: string; revision: string }, registry: Registry): Promise<SaveOutcome> {
  let real: string
  try {
    real = await whereItIsNow(file, roots)
  } catch (error) {
    const moved = error instanceof InputError && error.message.includes('no longer the file')
    return { ok: false, problem: moved ? 'moved' : 'gone', reason: error instanceof Error ? error.message : String(error) }
  }
  const opened = await readSourceFile(real).catch(() => null)
  if (opened === null) return { ok: false, problem: 'gone', reason: `${file.name}: cannot be read` }
  if (opened.revision !== body.revision) return { ok: false, problem: 'conflict', reason: `${file.name} changed on disk after it was opened` }

  const bytes = Buffer.from(body.text, 'utf8')
  if (bytes.byteLength > MAX_FILE_BYTES) return { ok: false, problem: 'tooLarge', reason: `${file.name} would be ${bytes.byteLength} bytes, over the ${MAX_FILE_BYTES}-byte limit` }
  const unreadable = await unreadableProblem(body.text, registry)
  if (unreadable !== null) return { ok: false, problem: 'unreadable', reason: unreadable.slice(0, 200) }

  // The rename that ends a save replaces the folder's entry and never asks whether the file itself could be written, so that is asked here, before anything is made beside the file.
  try {
    await access(real, constants.W_OK)
  } catch (error) {
    const vanished = errCode(error) === 'ENOENT'
    return { ok: false, problem: vanished ? 'gone' : 'failed', reason: vanished ? `${file.name}: cannot be read` : `${file.name} is read-only for this user, so it was not saved over` }
  }

  const temporary = join(dirname(real), `.${basename(real)}.${randomBytes(6).toString('hex')}.tmp`)
  let made = false
  try {
    // The permissions are read here, as late as can be: a file that vanished meanwhile is gone, not failed.
    const mode = (await stat(real)).mode & 0o777
    const handle = await open(temporary, 'wx', 0o600)
    // From here the temporary file is this save's to remove; before, nothing of ours stands there.
    made = true
    try {
      await handle.writeFile(bytes)
      await handle.sync()
      await handle.chmod(mode)
    } finally {
      await handle.close()
    }
    // Looked at once more just before the rename, so a change that came during the write is not written over either.
    const latest = await readSourceFile(real).catch(() => null)
    if (latest === null) {
      await rm(temporary, { force: true })
      return { ok: false, problem: 'gone', reason: `${file.name}: cannot be read` }
    }
    if (latest.revision !== body.revision) {
      await rm(temporary, { force: true })
      return { ok: false, problem: 'conflict', reason: `${file.name} changed on disk after it was opened` }
    }
    await rename(temporary, real)
  } catch (error) {
    // Whatever failed after the temporary file was made, it goes: the original was never touched.
    if (made) await rm(temporary, { force: true })
    const vanished = errCode(error) === 'ENOENT'
    return { ok: false, problem: vanished ? 'gone' : 'failed', reason: error instanceof Error ? error.message : String(error) }
  }
  return { ok: true, revision: revisionOf(bytes) }
}
