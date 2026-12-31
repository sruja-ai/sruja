import { resolvedAboutOf } from '../../src/model/about.ts'
import type { ModelEdge, ModelNode } from '../../src/model/types.ts'
import { MAX_FILE_BYTES } from './readInput.ts'
import type { Review } from './review.ts'
import { findTrackedPaths, mappingsFile, relative, sourceInventory, withSizes, type Git } from './sourceInventory.ts'

type Read = (mode: string, id: string, path: string) => Promise<Review[] | undefined>
type Change = { before: string; after: string; status: string; ranges?: [number, number][] }

function citation(tool: string) {
  const match = /:([1-9]\d*)$/.exec(tool)
  const path = (match ? tool.slice(0, match.index) : tool).replace(/^\.\//, '')
  const line = match ? Number(match[1]) : undefined
  if (!relative(path) || (line && !Number.isSafeInteger(line))) return
  // Extensionless tool names and prose are common. Accept bare names only with Git evidence.
  return { path, line, needsGitEvidence: !path.includes('/') && !/\.\w+$/.test(path) }
}

function changedPaths(git: Git, base: string, head: string) {
  const fields = git('diff', '--raw', '--no-abbrev', '-z', '-M', base, head, '--').toString().split('\0')
  const paths = new Map<string, Change>()
  for (let i = 0; i < fields.length - 1;) {
    const [, , before, after, status] = fields[i++]!.split(' ')
    const old = fields[i++]!
    if (!before || !after || !status) throw new Error('invalid change')
    const change = { before, after, status }
    if (!status.startsWith('C')) paths.set(old, change)
    if (/^[RC]/.test(status)) paths.set(fields[i++]!, change)
    if (paths.size > 5000) throw new Error('too many changed paths')
  }
  paths.delete(mappingsFile)
  return paths
}

/** Only deleted/replaced base lines count. Inserting text above a citation merely shifts it. */
function edited(git: Git, change: Change, line: number) {
  if (change.before === change.after || !/^[MR]/.test(change.status)) return false
  if (!change.ranges) {
    change.ranges = []
    try {
      for (const id of [change.before, change.after]) {
        if (Number(git('cat-file', '-s', id)) > MAX_FILE_BYTES) return false
      }
      const patch = git('diff', '--no-ext-diff', '--no-textconv', '--no-color', '-U0', change.before, change.after).toString()
      for (const hit of patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+/gm)) {
        change.ranges.push([Number(hit[1]), Number(hit[2] ?? 1)])
      }
    } catch {
      // Binary, missing or oversized patches still have a file-level advisory.
    }
  }
  return change.ranges.some(([start, count]) => line >= start && line < start + count)
}

function factOf(item: ModelNode | ModelEdge, key: string) {
  if (!key) return ''
  const value = Object.hasOwn(item.props, key) ? item.props[key] :
    key === 'type' && 'type' in item ? item.type :
    key === 'name' && 'name' in item ? item.name :
    key === 'label' && 'label' in item ? item.label : undefined
  return ` ${key}=${JSON.stringify(value) ?? 'unknown'}`
}

export async function sourceAdvisory(git: Git, base: string, head: string, read: Read, root = '.') {
  const changes = changedPaths(git, base, head)
  const { candidates, mappings, invalid, truncated } = sourceInventory(git, head, root)
  const bareNames = new Map<string, number>()
  let skipped = 0
  const matched = new Set<string>()
  const lines: string[] = []
  let omitted = 0
  function report(path: string, subject: string, line?: number) {
    matched.add(path)
    if (lines.length >= 100) { omitted++; return }
    const change = changes.get(path)!
    const { status } = change
    const detail = line ? `:${line}${edited(git, change, line) ? ', cited line edited directly' : ''}` : ''
    const action = status === 'D' ? 'deleted' : status.startsWith('R') ? 'renamed' : 'changed'
    lines.push(`${subject} may be out of date (${action} ${path}${detail})`)
  }

  let budget = 4 * MAX_FILE_BYTES
  let remaining = 256
  const pending = new Set(mappings)
  const limited = new Set(candidates.keys())
  for (const { path, id, size } of withSizes(git, head, candidates)) {
    if (remaining <= 0) break
    if (size > MAX_FILE_BYTES || size > budget) continue
    limited.delete(path)
    remaining--
    budget -= size
    const reviews = await read('100644', id, path)
    if (!reviews) continue
    for (const { model, name } of reviews) {
      const diagram = name ? `${path} [${name}]` : path
      const names = new Map(model.nodes.map(node => [node.id, node.name]))
      function citations(item: ModelNode | ModelEdge, subject: string) {
        for (const [key, evidence] of Object.entries(item.evidence ?? {})) {
          if (evidence.tool === undefined) continue
          const source = citation(evidence.tool)
          if (!source) { skipped++; continue }
          if (changes.has(source.path)) report(source.path, subject + factOf(item, key), source.line)
          else if (source.needsGitEvidence) bareNames.set(source.path, (bareNames.get(source.path) ?? 0) + 1)
        }
      }
      const subject = (node: ModelNode) => `${diagram} — ${node.name} [${node.id}] (owner: ${resolvedAboutOf(model, node.id).owner?.value ?? 'unknown'})`
      for (const node of model.nodes) if (node.evidence) citations(node, subject(node))
      for (const edge of model.edges) {
        if (edge.evidence) citations(edge, `${diagram} — ${names.get(edge.from)} → ${names.get(edge.to)} [${edge.id}] (owner: unknown)`)
      }
      for (const item of pending) {
        if (item.diagram !== path || (item.name === undefined ? reviews.length > 1 : item.name !== name)) continue
        const node = model.nodes.find(node => node.id === item.block)
        if (!node) continue
        pending.delete(item)
        const label = subject(node)
        for (const file of changes.keys()) {
          if (file === item.prefix || file.startsWith(item.prefix + '/')) report(file, label)
        }
      }
    }
  }
  const trackedNames = findTrackedPaths(git, head, bareNames.keys())
  for (const [name, count] of bareNames) if (!trackedNames.has(name)) skipped += count
  const stale = [...pending].filter(item => !limited.has(item.diagram)).length
  if (omitted) lines.push(`${omitted} additional matches omitted.`)
  lines.push(`Skipped non-path citations: ${skipped}. Unmapped paths: ${changes.size - matched.size}. Stale IDs: ${stale}. Invalid mappings: ${invalid}.`)
  if (limited.size || truncated) {
    lines.push(`Scan limit reached. Skipped ${limited.size} JSON files.${truncated ? ' More were not listed.' : ''} ` +
      `To check a skipped diagram, map it in ${mappingsFile} so it is read first, or narrow the scan with --project. ` +
      `Files over ${MAX_FILE_BYTES / 1024 / 1024} MiB are always skipped.`)
  }
  return { lines, matched: matched.size }
}
