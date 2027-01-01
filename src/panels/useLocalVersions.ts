import { useEffect, useState } from 'react'
import { localVersions } from '../io/localVersions.ts'
import type { LocalVersion } from '../io/localVersions.ts'
import { missedAutomaticVersion } from '../io/versionMissed.ts'
import type { TimelineRevision } from '../io/timeline.ts'

export function revision(row: LocalVersion): TimelineRevision {
  return {
    id: row.id, label: row.label, source: 'local', scope: 'diagram', openable: false,
    at: new Date(row.at).toISOString(), model: row.model, summaryLines: [], localKind: row.kind,
  }
}

export function useLocalVersions(id: string) {
  const [rows, setRows] = useState<TimelineRevision[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void localVersions(id).then(items => {
      if (live) setRows(items.map(revision))
    }).catch(() => {
      if (live) setError('Cannot read local versions. Check this browser’s storage permissions.')
    })
    return () => { live = false }
  }, [id])
  const warning = missedAutomaticVersion(id) ? 'An automatic version could not be saved. Check browser storage and save a named version.' : ''
  return { rows, setRows, error: error || warning }
}
