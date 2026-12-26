import { versionStanding } from './versionStanding.ts'
import { openTasks } from './openTasks.ts'
import { packRegistry, packsOfModel } from '../packs/appRegistry.ts'
import { parseDrawingValue } from './parseDrawing.ts'
import { portfolioScan } from './portfolio.ts'
import { listPortfolio } from './portfolioDirectory.ts'
import { fetchTeamShare } from './share.ts'

/** Fetch only links listed to this account. Bound concurrency and release each design after summarising it. */
export async function workspacePortfolio(token: string, current: () => boolean, progress: (done: number, all: number) => void, includeTasks = false, includeReviews = false) {
  const scan = portfolioScan(Date.now(), true)
  const { systems, complete } = await listPortfolio(token, current)
  let index = 0
  let done = 0
  async function read() {
    while (current() && index < systems.length) {
      const item = systems[index++]!
      try {
        const response = await fetchTeamShare(item.id, token, includeReviews)
        if (!current()) return
        if (!response.ok) {
          scan.skip()
        } else {
          const { version = 1, diagram, title } = response.value
          const file = await parseDrawingValue(diagram, packRegistry, { keepExtraBlockTypes: true })
          if (!current()) return
          if (!file.ok) scan.skip()
          else {
            const changed = version !== item.version
            const tasks = includeTasks ? await openTasks(item.id, token) : undefined
            if (!current()) return
            const standing = includeReviews ? await versionStanding(item.id, token, response.value.linkMadeAt, version) : undefined
            if (!current()) return
            scan.add({ standing, tasks, id: item.id, name: title || item.title, version, publishedAt: changed ? undefined : item.publishedAt },
              file.model, [{ ...file, name: file.name || title || item.title }, ...file.others], packsOfModel,
              standing === null || tasks === null || changed || Boolean(file.warnings.length || file.leftOut.length))
          }
        }
      } catch {
        scan.skip()
      }
      if (current()) progress(++done, systems.length)
    }
  }
  await Promise.all([read(), read(), read()])
  return current() ? scan.finish(complete) : null
}
