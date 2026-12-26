import { isRecord } from '../model/guards.ts'
import { parseIsoDate } from '../model/isoDate.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, WAIT_ASK } from './shareRequest.ts'

export type OpenTask = { thread?: string; owner: string; due: string; version: number }

/** A missing or older service response is unknown, never an empty queue. */
export async function openTasks(id: string, token: string): Promise<OpenTask[] | null> {
  try {
    const response = await askShareServiceFor(sharePath(id) + '/feedback?view=tasks', {
      method: 'GET', headers: { Authorization: 'Bearer ' + token },
    }, WAIT_ASK)
    if (typeof response === 'string' || !response.ok) return null
    const data: unknown = await response.json()
    if (!isRecord(data) || !Array.isArray(data.tasks)) return null
    const tasks: OpenTask[] = []
    for (const item of data.tasks) {
      if (!isRecord(item) || typeof item.owner !== 'string' || !item.owner.trim() ||
        typeof item.due !== 'string' || item.due.length !== 10 || parseIsoDate(item.due) === null ||
        typeof item.version !== 'number' || !Number.isSafeInteger(item.version) || item.version < 1) return null
      if (item.thread !== undefined && (typeof item.thread !== 'string' || !/^[0-9a-f-]{36}$/.test(item.thread))) return null
      tasks.push({ thread: item.thread, owner: item.owner, due: item.due, version: item.version })
    }
    return tasks.sort((a, b) => a.due.localeCompare(b.due))
  } catch {
    return null
  }
}
