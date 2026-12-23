import { pageStorage } from '../io/storage.ts'
import { isRecord } from '../model/guards.ts'

export type TeamPublishPrefs = { title?: string; days?: 30 | 90 | 365 }

const prefsKey = (id: string, uid: string): string => `sruja:teamPublishPrefs:${id}:${uid}`

export function teamPublishPrefs(id: string, uid: string): TeamPublishPrefs {
  try {
    const value: unknown = JSON.parse(pageStorage().getItem(prefsKey(id, uid)) ?? '{}')
    if (!isRecord(value)) return {}
    const { title, days } = value
    return {
      ...(typeof title === 'string' ? { title } : {}),
      ...(days === 30 || days === 90 || days === 365 ? { days } : {}),
    }
  } catch {
    return {}
  }
}

export function setTeamPublishPrefs(id: string, uid: string, prefs: TeamPublishPrefs): void {
  try {
    pageStorage().setItem(prefsKey(id, uid), JSON.stringify(prefs))
  } catch {
    // The current sheet can still show the edit when browser storage is unavailable.
  }
}
