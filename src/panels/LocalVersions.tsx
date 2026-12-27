import { useEffect, useRef, useState } from 'react'
import { saveVersion } from '../io/localVersions.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import { restoreVersion } from '../state/restoreVersion.ts'
import { revision } from './useLocalVersions.ts'

export function NameVersion({ id, model, saved }: {
  id: string; model: Model; saved: (rows: TimelineRevision[]) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  async function save() {
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      const rows = await saveVersion(id, model, 'named', name)
      saved(rows.map(revision))
      setNotice('Saved “' + name.trim() + '” in this browser.')
      setName('')
    } catch {
      setNotice('Could not save this version. Check available browser storage and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <form className="timeline__save" onSubmit={event => { event.preventDefault(); void save() }}>
        <input name="versionName" className="text-input" aria-label="Version name" placeholder="Name this version" maxLength={80}
          value={name} disabled={busy} onChange={event => { setName(event.target.value); setNotice('') }} />
        <button className="button" type="submit" disabled={busy || !name.trim()}>Save version</button>
      </form>
      {notice && <p className="timeline__note" role="status">{notice}</p>}
    </div>
  )
}

export function RestoreVersion({ id, model, snapshot, label }: {
  id: string; model: Model; snapshot: Model; label: string
}) {
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => () => attempt.current?.abort(), [])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (JSON.stringify(model) === JSON.stringify(snapshot)) return null
  if (!confirm) return <button className="button" type="button" onClick={() => setConfirm(true)}>Restore this version</button>
  return (
    <div className="timeline__notice">
      <p>Restore “{label}”? This replaces the drawing, comments and review records in this diagram. We’ll save the current copy first. Published versions stay unchanged.</p>
      {error && <p role="alert">{error}</p>}
      <div className="timeline__actions">
        <button type="button" className="button" disabled={busy} onClick={() => {
          setBusy(true)
          attempt.current = new AbortController()
          void restoreVersion(id, model, snapshot, attempt.current.signal).catch(reason => {
            setError(reason instanceof Error ? reason.message : 'Could not restore this version.')
            setBusy(false)
          })
        }}>{busy ? 'Restoring…' : 'Confirm restore'}</button>
        <button type="button" className="button" disabled={busy} onClick={() => { setConfirm(false); setError('') }}>Cancel</button>
      </div>
    </div>
  )
}
