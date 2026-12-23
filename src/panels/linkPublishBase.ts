import { fetchTeamShare, fetchTeamVersion } from '../io/share.ts'
import { ownedRecordOf, originOf, setTeamLinkRecord } from '../state/teamLinks.ts'
import type { TeamLinkRecord } from '../state/teamLinks.ts'

/** Prepares the exact published base of the open copy. The local drawing is never replaced. */
export async function rememberLinkPublishBase(
  id: string, diagramId: string, uid: string, token: string, isCurrent: () => boolean, replace: boolean,
): Promise<boolean> {
  const from = originOf(diagramId)
  if (from?.share !== id) return true
  const prior = ownedRecordOf(id)
  if (prior && (!replace || prior.version === from.version)) {
    if (replace && prior.publisherUid !== uid) setTeamLinkRecord(id, { ...prior, publisherUid: uid })
    return true
  }
  const was = await fetchTeamVersion(id, from.version, token)
  if (!isCurrent()) return true
  const fallback = !was.ok && was.reason === 'none' ? await fetchTeamShare(id, token) : null
  const stillOpen = originOf(diagramId)
  if (!isCurrent() || stillOpen?.version !== from.version || stillOpen.share !== id) return true

  // Links from before version history kept one published diagram. Only use it when its number matches the copy.
  const sameVersion = fallback?.ok && (fallback.value.version ?? 1) === from.version ? fallback.value : null
  const version = was.ok ? was.value : null
  const diagram = version?.diagram ?? sameVersion?.diagram
  if (diagram == null) return false
  const record: TeamLinkRecord = {
    version: from.version, note: version?.note ?? '', summary: version?.summary ?? '', landing: version?.landing,
    diagramJson: JSON.stringify(diagram), publishedAt: version?.publishedAt ?? '',
    title: prior?.title ?? sameVersion?.title ?? '', days: prior?.days ?? 90, publisherUid: uid,
  }
  setTeamLinkRecord(id, record)
  return true
}
