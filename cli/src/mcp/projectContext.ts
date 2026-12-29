import { opendir, realpath, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { MAX_PROJECT_BYTES, MAX_PROJECT_READS } from '../../../src/io/projectLinks.ts'
import { isRecord } from '../../../src/model/guards.ts'
import { systemContext } from '../context.ts'
import { InputError } from '../readInput.ts'
import { schema, toolOf, TRUST } from './contract.ts'
import { discoveryRoot, resolveAllowedFile } from './paths.ts'
import type { McpContext } from './tools.ts'

const { object, trust, list, string, revision, strings } = schema
const summary = object({ path: string, revision, diagrams: strings, components: strings, more: { type: 'boolean' } })
const discover = toolOf('project_context',
  'Start here for greenfield and brownfield architecture. Find existing Sruja diagrams in this project, including drafts. Read relevant system_context before proposing changes. This does not search hosted workspaces.',
  object({}), object({ trust, files: list(summary), incomplete: { type: 'boolean' }, next: string }))

export const projectTools = (context: McpContext) => context.roots[0]?.project ? [discover] : []

export async function projectContext(context: McpContext) {
  const root = context.roots[0]
  if (!root?.project) throw new InputError('Project discovery requires --project.')
  const base = await discoveryRoot(root)
  const pending = base ? [base] : []
  const files = []
  let entries = 0
  let reads = 0
  let bytes = 0
  let incomplete = false
  // Only return summaries for drawings accepted by the same reader as system_context.
  scan: while (pending.length && base) {
    const folder = pending.pop()!
    if (await realpath(folder) !== folder) throw new InputError('The project folder changed during discovery.')
    for await (const entry of await opendir(folder)) {
      if (++entries > 1000) {
        incomplete = true
        break scan
      }
      if (entry.name.startsWith('.')) continue
      const absolute = join(folder, entry.name)
      if (entry.isDirectory()) pending.push(absolute)
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const path = relative(base, absolute)
      try {
        const checked = await resolveAllowedFile(path, [root])
        bytes += (await stat(checked)).size
        if (++reads > MAX_PROJECT_READS || bytes > MAX_PROJECT_BYTES) {
          incomplete = true
          break scan
        }
        const data = await systemContext({ path: checked }, context.registry)
        const diagrams: string[] = []
        const components: string[] = []
        for (const item of data.items) {
          if (!isRecord(item)) continue
          if (item.kind === 'diagram') diagrams.push([item.name || item.id, item.purpose].filter(Boolean).join(' — ').slice(0, 240))
          if (item.kind === 'component') components.push(String(item.name).slice(0, 100))
        }
        files.push({ path, revision: data.revision, diagrams, components: components.slice(0, 8), more: data.nextOffset !== null || components.length > 8 })
      } catch (error) {
        if (!(error instanceof InputError)) throw error
        incomplete = true
      }
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path))
  return {
    trust: TRUST, files, incomplete,
    next: 'Use system_context with each relevant path and revision. Compare accepted decisions and dependencies with code you can inspect. Flag conflicts and unknowns. Use draw_diagram for a new proposal or review_open and review_preview for a change to an existing diagram.',
  }
}
