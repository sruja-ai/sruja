import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, resolve, sep } from 'node:path'
import { InputError } from '../readInput.ts'

/**
 * Turns the directories an operator granted into the real paths a request is held to. Throws
 * InputError when one of them is not a directory that exists.
 */
export async function allowedRoots(directories: readonly string[]): Promise<string[]> {
  const roots: string[] = []
  for (const directory of directories) {
    const real = await realpath(directory).catch(() => null)
    if (real === null) throw new InputError(`${directory}: is not a directory that exists`)
    const stats = await lstat(real)
    if (!stats.isDirectory()) throw new InputError(`${directory}: is not a directory`)
    roots.push(real)
  }
  return roots
}

/**
 * The real path of a file a request named, held to the operator's directories. A relative path is
 * read under the first granted directory. Refuses symbolic links, anything that is not a regular
 * file, and any path whose real location is outside every granted directory, so `..` cannot walk
 * out and a link cannot point out. Throws InputError with the reason.
 */
export async function resolveAllowedFile(requested: string, roots: readonly string[]): Promise<string> {
  if (requested === '' || requested.includes('\0')) throw new InputError('the path is empty or holds a null byte')
  if (roots.length === 0) throw new InputError('no directory was granted to this server')
  const absolute = isAbsolute(requested) ? requested : resolve(roots[0] ?? '.', requested)

  const stats = await lstat(absolute).catch(() => null)
  if (stats === null) throw new InputError(`${requested}: cannot be read`)
  if (stats.isSymbolicLink()) throw new InputError(`${requested}: is a symbolic link, which this server does not follow`)
  if (!stats.isFile()) throw new InputError(`${requested}: is not a regular file`)

  const real = await realpath(absolute)
  const allowed = roots.some((root) => real === root || real.startsWith(root.endsWith(sep) ? root : root + sep))
  if (!allowed) throw new InputError(`${requested}: is outside the directories this server was allowed`)
  return real
}
