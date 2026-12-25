import { projectResolver, type ProjectDocument } from '../../src/io/projectLinks.ts'
import { drawingValue } from './drawingValue.ts'
import { allowedRoots, resolveAllowedFile } from './mcp/paths.ts'
import { nodeRegistry } from './packs.ts'
import { InputError, readSourceFile, textOf } from './readInput.ts'
import type { Io } from './run.ts'

const MAX_FILES = 100
const MAX_BYTES = 25 * 1024 * 1024
const MAX_DEPTH = 32
const MAX_LINKS = 1000

/** Explicitly opt into reading other documents. Ordinary file commands never traverse a project. */
export async function projectCheck(args: readonly string[], io: Io): Promise<number> {
  const [root, entry] = args
  if (!root || !entry || args.length !== 2) throw new InputError('project-check: name a directory and a root-relative entry file')
  const roots = await allowedRoots([root])
  let files = 0
  let bytes = 0
  const project = projectResolver(async path => {
    if (++files > MAX_FILES) throw new InputError(`project exceeds ${MAX_FILES} file reads`)
    const file = await readSourceFile(await resolveAllowedFile(path, roots))
    bytes += file.bytes.byteLength
    if (bytes > MAX_BYTES) throw new InputError(`project exceeds ${MAX_BYTES} bytes`)
    return drawingValue(textOf(file), 'project-check')
  }, nodeRegistry())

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

  documents.add(await project.open(entry))
  for (const document of documents) {
    for (const id of document.diagrams.keys()) await visit(document, id)
  }
  if (!links) io.out('No project links.')
  return failed ? 1 : 0
}
