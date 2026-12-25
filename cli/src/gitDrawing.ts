import { execFileSync } from 'node:child_process'
import { InputError, MAX_FILE_BYTES, revisionOf, type SourceFile } from './readInput.ts'

/** Read one committed file without checking it out or fetching missing objects in a partial clone. */
export function gitDrawing(ref: string, path: string): SourceFile {
  const git = (...args: string[]) => execFileSync('git', ['--literal-pathspecs', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_FILE_BYTES, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
  })
  let failure = `diff: cannot resolve local Git revision ${ref}`
  try {
    const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').toString().trim()
    failure = `diff: expected a regular file at ${ref}:${path}. If it moved, give its old path before its current path.`
    const entry = git('ls-tree', '-z', commit, '--', path).toString()
    const blob = /^100(?:644|755) blob ([0-9a-f]+)\t[^\0]+\0$/.exec(entry)?.[1]
    if (!blob) throw new InputError(failure)
    failure = `diff: cannot read ${ref}:${path} locally`
    if (Number(git('cat-file', '-s', blob)) > MAX_FILE_BYTES) throw new InputError(`diff: ${ref}:${path} exceeds the size limit`)
    const bytes = git('cat-file', 'blob', blob)
    return { path: `${ref}:${path}`, bytes, revision: revisionOf(bytes) }
  } catch (error) {
    if (error instanceof InputError) throw error
    throw new InputError(failure)
  }
}
