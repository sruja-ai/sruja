import { open } from 'node:fs/promises'
import { MAX_PROJECT_BYTES, MAX_PROJECT_READS, projectResolver, type ProjectDocument } from '../../src/io/projectLinks.ts'
import { drawingValue } from './drawingValue.ts'
import { allowedRoots, resolveAllowedFile } from './mcp/paths.ts'
import { nodeRegistry } from './packs.ts'
import { InputError, MAX_FILE_BYTES } from './readInput.ts'
import type { Io } from './run.ts'

const MAX_DEPTH = 32
const MAX_LINKS = 1000

class GitFailure extends Error {}
class ProjectLimit extends InputError {}

/** Explicitly opt into reading other documents. Ordinary file commands never traverse a project. */
export async function projectCheck(args: readonly string[], io: Io): Promise<number> {
  const [root, entry] = args
  if (!root || !entry || args.length !== 2) throw new InputError('project-check: name a directory and a root-relative entry file')
  const roots = await allowedRoots([root])
  let bytes = 0
  return checkGraph(entry, io, async path => {
    const handle = await open(await resolveAllowedFile(path, roots), 'r')
    try {
      const { size } = await handle.stat()
      if (size > MAX_FILE_BYTES) throw new InputError(`file exceeds ${MAX_FILE_BYTES} bytes`)
      // Reserve before reading. Bound the actual read even if the file grows during validation.
      if (bytes + size > MAX_PROJECT_BYTES) throw new ProjectLimit(`project exceeds ${MAX_PROJECT_BYTES} bytes`)
      bytes += size
      const buffer = Buffer.alloc(size)
      let offset = 0
      while (offset < size) {
        const { bytesRead } = await handle.read(buffer, offset, size - offset)
        if (!bytesRead) throw new InputError('file changed while reading')
        offset += bytesRead
      }
      if ((await handle.stat()).size !== size) throw new InputError('file changed while reading')
      return drawingValue(new TextDecoder('utf-8', { fatal: true }).decode(buffer), 'project-check')
    } finally {
      await handle.close()
    }
  })
}

export function checkCommittedProject(root: string, entry: string, commit: string, io: Io, execute: (...args: string[]) => Buffer) {
  function git(...args: string[]) {
    try {
      return execute(...args)
    } catch (cause) {
      throw new GitFailure('Could not read the committed project', { cause })
    }
  }
  let bytes = 0
  return checkGraph(entry, io, async path => {
    const file = root === '.' ? path : root + '/' + path
    const row = git('--literal-pathspecs', 'ls-tree', '--full-tree', '-z', commit, '--', file).toString()
    const blob = /^100(?:644|755) blob ([0-9a-f]+)\t([^\0]+)\0$/.exec(row)
    if (!blob || blob[2] !== file) throw new InputError('expected a committed regular file at ' + file)
    const size = Number(git('cat-file', '-s', blob[1]!))
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_BYTES) throw new InputError('invalid file size')
    if ((bytes += size) > MAX_PROJECT_BYTES) throw new ProjectLimit(`project exceeds ${MAX_PROJECT_BYTES} bytes`)
    const buffer = git('cat-file', 'blob', blob[1]!)
    return drawingValue(new TextDecoder('utf-8', { fatal: true }).decode(buffer), 'architecture-check')
  })
}

async function checkGraph(entry: string, io: Io, read: (path: string) => Promise<unknown>) {
  let files = 0
  const project = projectResolver(async path => {
    if (++files > MAX_PROJECT_READS) throw new ProjectLimit(`project exceeds ${MAX_PROJECT_READS} file reads`)
    return read(path)
  }, nodeRegistry(), { cacheFailures: true })

  // Check sibling diagrams too, without treating membership in a bundle as a navigation edge.
  const documents = new Set<ProjectDocument>()
  const active = new Set<string>()
  const visited = new Set<string>()
  let links = 0
  let failed = false
  async function visit(source: ProjectDocument, diagram: string): Promise<void> {
    const key = JSON.stringify([source.documentId, diagram])
    if (active.has(key)) {
      io.out(`cycle back to ${source.path}#${diagram}`)
      return
    }
    if (visited.has(key)) return
    if (active.size >= MAX_DEPTH) throw new InputError(`project exceeds ${MAX_DEPTH} levels`)
    active.add(key)
    visited.add(key)
    for (const link of source.links) {
      if (link.diagram !== diagram) continue
      if (++links > MAX_LINKS) throw new InputError(`project exceeds ${MAX_LINKS} links`)
      const label = `${source.path}#${diagram}/${link.block} → ${link.document}#${link.diagramId}`
      let resolved
      try {
        resolved = await project.follow(source, link)
      } catch (error) {
        if (error instanceof GitFailure || error instanceof ProjectLimit) throw error
        failed = true
        io.err(`${label}: ${error instanceof Error ? error.message : String(error)}`)
        continue
      }
      documents.add(resolved.target)
      io.out(label)
      await visit(resolved.target, resolved.diagram.id)
    }
    active.delete(key)
  }

  try {
    documents.add(await project.open(entry))
  } catch (error) {
    if (error instanceof GitFailure) throw error
    throw new InputError(`${entry}: ${error instanceof Error ? error.message : String(error)}`)
  }
  for (const document of documents) {
    for (const id of document.diagrams.keys()) await visit(document, id)
  }
  if (!links) io.out('No project links.')
  return failed ? 1 : 0
}
