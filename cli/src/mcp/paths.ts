import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, resolve, sep } from 'node:path'
import { InputError } from '../readInput.ts'

/** One directory an operator granted: the path as typed, and the real path it comes to. */
export type GrantedRoot = { given: string; real: string }

/** Whether a path is a root or lies under it. */
function contains(root: string, path: string): boolean {
  return path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
}

/**
 * Turns the directories an operator granted into the two paths a request is held to: the one
 * written, so a grant typed through a link still matches what a request names, and the real one,
 * so a link cannot point out. Throws InputError when one is not a directory that exists.
 */
export async function allowedRoots(directories: readonly string[]): Promise<GrantedRoot[]> {
  const roots: GrantedRoot[] = []
  for (const directory of directories) {
    const given = resolve(directory)
    const real = await realpath(given).catch(() => null)
    if (real === null) throw new InputError(`${directory}: is not a directory that exists`)
    const stats = await lstat(real)
    if (!stats.isDirectory()) throw new InputError(`${directory}: is not a directory`)
    roots.push({ given, real })
  }
  return roots
}

/**
 * The real path of a file a request named, held to the operator's directories. A relative path is
 * read under the first granted directory. Refuses symbolic links, anything that is not a regular
 * file, and any path whose real location is outside every granted directory, so `..` cannot walk
 * out and a link cannot point out. A path outside both the written and the real grants is refused
 * before the filesystem is touched: on Windows a UNC path would open a connection if resolved.
 * Throws InputError with the reason.
 */
export async function resolveAllowedFile(requested: string, roots: readonly GrantedRoot[]): Promise<string> {
  if (requested === '' || requested.includes('\0')) throw new InputError('the path is empty or holds a null byte')
  if (roots.length === 0) throw new InputError('no directory was granted to this server')
  // A relative path is read under the first granted directory; `..` is resolved without touching anything.
  const absolute = isAbsolute(requested) ? resolve(requested) : resolve(roots[0]?.given ?? '.', requested)
  const inside = (path: string) => roots.some((root) => contains(root.given, path) || contains(root.real, path))
  if (!inside(absolute)) throw new InputError(`${requested}: is outside the directories this server was allowed`)

  const stats = await lstat(absolute).catch(() => null)
  if (stats === null) throw new InputError(`${requested}: cannot be read`)
  if (stats.isSymbolicLink()) throw new InputError(`${requested}: is a symbolic link, which this server does not follow`)
  if (!stats.isFile()) throw new InputError(`${requested}: is not a regular file`)

  // A link in a parent can still point out, so the real location is held to the real directories again.
  const real = await realpath(absolute)
  if (!roots.some((root) => contains(root.real, real))) throw new InputError(`${requested}: is outside the directories this server was allowed`)
  return real
}
