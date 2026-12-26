import { searchWorkspaceDirectory } from './workspaceDirectory.ts'
import type { DirectorySystem } from './workspaceDirectory.ts'
import type { Reply } from './shareRequest.ts'

export type PortfolioPageSearch = (query: { words: string; team: string }, cursor: string | null, token: string) => Promise<Reply<{ systems: DirectorySystem[]; total: number; teams: string[]; cursor?: string }>>

/** Lists a stable best-effort snapshot of the caller's full Workspace directory. */
export async function listPortfolio(
  token: string,
  current: () => boolean,
  search: PortfolioPageSearch = searchWorkspaceDirectory,
): Promise<{ systems: DirectorySystem[]; complete: boolean }> {
  const systems = new Map<string, DirectorySystem>()
  const cursors = new Set<string>()
  let cursor: string | null = null
  let total: number | undefined
  let complete = true
  while (systems.size < 200 && cursors.size < 200) {
    if (!current()) return { systems: [], complete: false }
    let reply
    try { reply = await search({ words: '', team: '' }, cursor, token) } catch { complete = false; break }
    if (!current()) return { systems: [], complete: false }
    if (!reply.ok) { complete = false; break }
    const page = reply.value
    if (total !== undefined && page.total !== total) complete = false
    if (total === undefined) total = page.total
    const before = systems.size
    for (const system of page.systems) systems.set(system.id, system)
    if (systems.size >= Math.min(total, 200)) {
      if (systems.size !== total || page.cursor !== undefined) complete = false
      break
    }
    if (!page.cursor || systems.size === before || cursors.has(page.cursor)) { complete = false; break }
    cursors.add(page.cursor)
    cursor = page.cursor
  }
  if (!current()) return { systems: [], complete: false }
  if (total === undefined || total > 200 || systems.size !== total) complete = false
  return { systems: [...systems.values()].slice(0, 200), complete }
}
