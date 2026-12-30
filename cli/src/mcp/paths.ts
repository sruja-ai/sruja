import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { InputError } from '../readInput.ts'

/** The folder inside a project that holds its diagrams, which a project grant reaches and nothing else beside it. */
export const ARCHITECTURE_FOLDER = 'architecture'

/**
 * One directory an operator granted: the path as typed, and the real path it comes to. A project
 * grant reaches only the `architecture` folder inside it, and that folder is looked at again on
 * each request rather than at start, since it may not exist yet.
 */
export type GrantedRoot = { given: string; real: string; project?: true }

/** Refusal for a project whose `architecture` folder has not been created, which is allowed at start. */
class MissingArchitectureFolder extends InputError {}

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
  for (const directory of directories) roots.push(await grantedRoot(directory))
  return roots
}

/**
 * The grant of one project folder, which reaches only the `architecture` folder inside it. The
 * project folder must exist. The `architecture` folder may be missing, since an agent creates it
 * after the server starts, but one that is already a symbolic link, or not a folder, is refused
 * here rather than on the first request. Throws InputError in each of those cases.
 */
export async function projectRoot(project: string): Promise<GrantedRoot> {
  const root: GrantedRoot = { ...await grantedRoot(project), project: true }
  await architectureBounds(root).catch((error: unknown) => {
    if (!(error instanceof MissingArchitectureFolder)) throw error
  })
  return root
}

/** The two paths of one directory that exists, or an InputError naming it. */
async function grantedRoot(directory: string): Promise<GrantedRoot> {
  const given = resolve(directory)
  const real = await realpath(given).catch(() => null)
  if (real === null) throw new InputError(`${directory}: is not a directory that exists`)
  const stats = await lstat(real)
  if (!stats.isDirectory()) throw new InputError(`${directory}: is not a directory`)
  return { given, real }
}

/**
 * The real path of a file a request named, held to the operator's directories. A relative path is
 * read under the first granted directory. Refuses symbolic links, anything that is not a regular
 * file, and any path whose real location is outside every granted directory, so `..` cannot walk
 * out and a link cannot point out. A path outside both the written and the real grants is refused
 * before the filesystem is touched: on Windows a UNC path would open a connection if resolved.
 * Under a project grant only the project's `architecture` folder is reachable, and that folder is
 * looked at again on every request: a missing one, or a link in its place, is refused.
 * Throws InputError with the reason.
 */
export async function resolveAllowedFile(requested: string, roots: readonly GrantedRoot[]): Promise<string> {
  if (requested === '' || requested.includes('\0')) throw new InputError('the path is empty or holds a null byte')
  if (roots.length === 0) throw new InputError('no directory was granted to this server')
  // A project grant is looked at again on each request, so its folder can be created after the server starts.
  const bounds = await Promise.all(roots.map((root) => (root.project ? architectureBounds(root) : root)))

  // A relative path is read under the first granted directory; `..` is resolved without touching anything.
  const absolute = isAbsolute(requested) ? resolve(requested) : resolve(bounds[0]?.given ?? '.', requested)
  const inside = (path: string) => bounds.some((root) => contains(root.given, path) || contains(root.real, path))
  if (!inside(absolute)) throw new InputError(`${requested}: is outside the directories this server was allowed`)

  const stats = await lstat(absolute).catch(() => null)
  if (stats === null) throw new InputError(`${requested}: cannot be read`)
  if (stats.isSymbolicLink()) throw new InputError(`${requested}: is a symbolic link, which this server does not follow`)
  if (!stats.isFile()) throw new InputError(`${requested}: is not a regular file`)

  // A link in a parent can still point out, so the real location is held to the real directories again.
  const real = await realpath(absolute)
  if (!bounds.some((root) => contains(root.real, real))) throw new InputError(`${requested}: is outside the directories this server was allowed`)
  return real
}

/**
 * Where a project grant's `architecture` folder is, as the two paths a request is held to. Throws
 * InputError when the folder is missing, is a symbolic link, is not a folder, or is not inside the
 * project it was found in. Nothing is created.
 */
async function architectureBounds(root: GrantedRoot): Promise<GrantedRoot> {
  const folder = join(root.given, ARCHITECTURE_FOLDER)
  const stats = await lstat(folder).catch(() => null)
  if (stats === null) throw new MissingArchitectureFolder(`the project has no ${ARCHITECTURE_FOLDER} folder yet`)
  if (stats.isSymbolicLink()) throw new InputError(`${folder}: is a symbolic link, which this server does not follow`)
  if (!stats.isDirectory()) throw new InputError(`${folder}: is not a folder`)
  const real = await realpath(folder)
  // The folder was reached by the typed project path, so a link somewhere along that path could
  // have led out: the real folder must still be inside the real project.
  if (!contains(root.real, real)) throw new InputError(`${folder}: is outside the directories this server was allowed`)
  return { given: folder, real, project: true }
}

/** Discovery is limited to the architecture directory of an explicit project grant. */
export async function discoveryRoot(root: GrantedRoot): Promise<string | null> {
  if (!root.project) throw new InputError('Project discovery requires --project.')
  try {
    return (await architectureBounds(root)).real
  } catch (error) {
    if (error instanceof MissingArchitectureFolder) return null
    throw error
  }
}
