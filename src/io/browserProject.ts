import type { Registry } from '../packs/registry.ts'
import { drawingProblems } from './drawingLimits.ts'
import { MAX_PROJECT_BYTES, MAX_PROJECT_READS, projectResolver } from './projectLinks.ts'
import { MAX_RESOURCE_FILE_BYTES } from './resources/resourceFile.ts'

/** A selection is a snapshot. No network, storage lookup or filename fallback is allowed. */
export function browserProject(files: readonly File[], registry: Registry) {
  const index = new Map<string, File>()
  let folder: string | undefined
  for (const file of files) {
    if (!file.name.endsWith('.json')) continue
    const parts = (file.webkitRelativePath || file.name).split('/')
    const root = parts.length > 1 ? parts.shift()! : ''
    if (folder !== undefined && folder !== root) throw new Error('Choose files from one folder at a time.')
    folder = root
    if (parts.some(part => !part || part === '.' || part === '..' || /[:\\?#\p{Cc}]/u.test(part))) {
      throw new Error('A file has an unsupported project path.')
    }
    const path = parts.join('/')
    if (index.has(path)) throw new Error(`Two files have the same path: ${path}. Choose their folder instead.`)
    index.set(path, file)
  }
  if (!index.size) throw new Error('Choose a folder or files containing JSON diagrams.')

  // List top-level files first without reading their contents.
  const entries = [...index.keys()].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
  let remaining = MAX_PROJECT_BYTES
  let reads = 0
  const resolver = projectResolver(async path => {
    const file = index.get(path)
    if (!file) throw new Error(`No file at ${path}. Choose the folder containing both diagrams.`)
    if (file.size > MAX_RESOURCE_FILE_BYTES) throw new Error(`${path} is larger than 5 MiB.`)
    if (file.size > remaining || reads >= MAX_PROJECT_READS) throw new Error('Project limit reached (100 reads or 25 MiB). Choose a smaller project.')
    remaining -= file.size
    reads++
    let bytes: ArrayBuffer
    try {
      bytes = await file.arrayBuffer()
    } catch {
      throw new Error(`Could not read ${path}. Check access or choose the folder again.`)
    }
    let raw: unknown
    try {
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      throw new Error(`${path} is not valid UTF-8 JSON.`)
    }
    const [problem] = drawingProblems(raw, path)
    if (problem) throw new Error(problem)
    return raw
  }, registry)
  return { entries, ...resolver }
}
