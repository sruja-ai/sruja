import { isRecord } from '../../src/model/guards.ts'
import { MAX_FILE_BYTES } from './readInput.ts'

export type Git = (...args: string[]) => Buffer
export type Mapping = { diagram: string; name?: string; block: string; prefix: string }
type TreeEntry = { mode: string; id: string; size: number }

export const mappingsFile = '.sruja/paths.json'

// Windows limits a whole command line to 32,767 characters.
const MAX_ARGUMENT_BYTES = 16_000
const MAX_PATH_BYTES = 4096

export function relative(path: string) {
  return !/[\\:\p{Cc}]/u.test(path) && !path.startsWith('~/') &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
}

// Committed .sruja/paths.json is an array of {diagram, block, prefix, name?}.
// A bundle needs its drawing name to disambiguate locally scoped block IDs.
function mapping(value: unknown): Mapping | undefined {
  if (!isRecord(value)) return
  const { diagram, name, block, prefix } = value
  if (typeof diagram !== 'string' || !relative(diagram) || typeof block !== 'string' || !block ||
    typeof prefix !== 'string' || (name !== undefined && typeof name !== 'string')) return
  const path = prefix.replace(/\/$/, '')
  if (relative(path)) return { diagram, name, block, prefix: path }
}

/** Returns the committed non-directory entries among the given literal paths, without listing the rest of the tree. */
export function findTrackedPaths(git: Git, head: string, paths: Iterable<string>) {
  const found = new Map<string, TreeEntry>()
  let batch: string[] = []
  let bytes = 0
  function flush() {
    if (!batch.length) return
    // Without this setting, Git on macOS rewrites decomposed accents in arguments and misses the committed name.
    for (const record of git('-c', 'core.precomposeunicode=false', 'ls-tree', '-lz', '--full-tree', head, '--', ...batch).toString().split('\0')) {
      const tab = record.indexOf('\t')
      const [mode, type, id, size] = record.slice(0, tab).split(/ +/)
      if (mode && id && type !== 'tree') found.set(record.slice(tab + 1), { mode, id, size: Number(size) })
    }
    batch = []
    bytes = 0
  }
  for (const path of new Set(paths)) {
    const length = Buffer.byteLength(path) + 1
    if (length > MAX_PATH_BYTES) continue
    if (bytes + length > MAX_ARGUMENT_BYTES) flush()
    batch.push(path)
    bytes += length
  }
  flush()
  return found
}

/** Lists committed JSON files under root. `truncated` means the listing outgrew Git's output buffer and is incomplete. */
function listJson(git: Git, head: string, root: string) {
  // ls-tree has no wildcards. Comparing with the empty tree lets Git filter by extension.
  const emptyTree = git('hash-object', '-t', 'tree', '--stdin').toString().trim()
  const scope = root === '.' ? '' : root.replace(/[\\*?[\]]/g, '\\$&') + '/'
  let output: Buffer
  let truncated = false
  try {
    output = git('diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', emptyTree, head, '--', `:(top)${scope}*.json`)
  } catch (error) {
    // execFileSync attaches the output read before it reached maxBuffer.
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOBUFS' ||
      !('stdout' in error) || !Buffer.isBuffer(error.stdout)) throw error
    output = error.stdout
    truncated = true
  }
  const files = new Map<string, Omit<TreeEntry, 'size'>>()
  const fields = output.toString().split('\0')
  // The last field is empty, or cut off when the listing is truncated.
  for (let i = 0; i + 2 < fields.length; i += 2) {
    const [, mode, , id] = fields[i]!.split(' ')
    if (!mode || !id) throw new Error('invalid Git tree record')
    files.set(fields[i + 1]!, { mode, id })
  }
  return { files, truncated }
}

/** Yields each candidate with its size, looked up in batches as the caller advances. */
export function* withSizes(git: Git, head: string, candidates: Map<string, string>) {
  const entries = [...candidates]
  for (let start = 0; start < entries.length; start += 256) {
    const batch = entries.slice(start, start + 256)
    const found = findTrackedPaths(git, head, batch.map(([path]) => path))
    for (const [path, id] of batch) {
      // Names that are not UTF-8 cannot be passed as arguments, so look those up by ID.
      yield { path, id, size: found.get(path)?.size ?? Number(git('cat-file', '-s', id)) }
    }
  }
}

/** Returns path mappings and regular JSON files in scope, mapped diagrams first. Throws when Git cannot read the tree. */
export function sourceInventory(git: Git, head: string, root: string) {
  const mappings: Mapping[] = []
  let invalid = 0
  const config = findTrackedPaths(git, head, [mappingsFile]).get(mappingsFile)
  if (config) {
    try {
      if (!config.mode.startsWith('100') || config.size > MAX_FILE_BYTES) throw new Error()
      const entries: unknown = JSON.parse(git('cat-file', 'blob', config.id).toString())
      if (!Array.isArray(entries) || entries.length > 256) throw new Error()
      for (const value of entries) {
        const item = mapping(value)
        if (!item) invalid++
        else if (root === '.' || item.diagram.startsWith(root + '/')) mappings.push(item)
      }
    } catch {
      invalid++
    }
  }

  const mapped = findTrackedPaths(git, head, mappings.map(item => item.diagram).filter(path => path.endsWith('.json')))
  const { files, truncated } = listJson(git, head, root)
  const candidates = new Map<string, string>()
  for (const [path, { mode, id }] of [...mapped, ...files]) {
    if (mode.startsWith('100') && path !== mappingsFile) candidates.set(path, id)
  }
  return { candidates, mappings, invalid, truncated }
}
