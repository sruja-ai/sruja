import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n/useT.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { saveVersion } from '../io/localVersions.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { Model } from '../model/types.ts'
import { restoreVersion, RestoreWriteError } from '../state/restoreVersion.ts'
import { revision } from './useLocalVersions.ts'

export function NameVersion({ id, model, saved }: {
  id: string; model: Model; saved: (rows: TimelineRevision[]) => string | void
}) {
  const t = useT()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useRef(false)
  const wasBusyRef = useRef(false)

  useEffect(() => {
    if (wasBusyRef.current && !busy && restoreFocusRef.current) {
      restoreFocusRef.current = false
      const input = inputRef.current
      const dialog = input?.closest('[role="dialog"]')
      const active = document.activeElement
      const lostFocus = active === null || active === document.body || active === document.documentElement || active === dialog
      if (input && lostFocus) input.focus()
    }
    wasBusyRef.current = busy
  }, [busy])

  async function save() {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    const active = document.activeElement
    restoreFocusRef.current = active === inputRef.current || active === submitRef.current
    setBusy(true)
    try {
      const rows = await saveVersion(id, model, 'named', trimmed)
      const displayLabel = saved(rows.map(revision))
      setNotice(t('history.savedNotice', { label: displayLabel || trimmed }))
      setName('')
    } catch {
      setNotice(t('history.saveError'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <form className="timeline__save" onSubmit={event => { event.preventDefault(); void save() }}>
        <input ref={inputRef} name="versionName" className="text-input" aria-label="Version name" placeholder="Name this version" maxLength={80}
          value={name} disabled={busy} onChange={event => { setName(event.target.value); setNotice('') }} />
        <button ref={submitRef} className="button" type="submit" disabled={busy || !name.trim()}>Save version</button>
      </form>
      {notice && <p className="timeline__note" role="status">{notice}</p>}
    </div>
  )
}

export function RestoreVersion({ id, model, snapshot, label, fromLabel, toLabel, changeSummary }: {
  id: string; model: Model; snapshot: Model; label: string
  fromLabel?: string; toLabel?: string; changeSummary?: string
}) {
  const t = useT()
  const attempt = useRef<AbortController | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const wasConfirmRef = useRef(false)
  useEffect(() => () => attempt.current?.abort(), [])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    if (!wasConfirmRef.current && confirm) cancelRef.current?.focus()
    wasConfirmRef.current = confirm
  }, [confirm])

  if (JSON.stringify(model) === JSON.stringify(snapshot)) return null
  if (!confirm) return <button className="button" type="button" onClick={() => setConfirm(true)}>Restore this version</button>
  return (
    <div className="timeline__notice">
      <p>{t('history.restore.confirmTitle', { label })}</p>
      {fromLabel && toLabel && (
        <p className="timeline__pair">{t('history.restore.comparing', { from: fromLabel, to: toLabel })}</p>
      )}
      {changeSummary && <p className="timeline__restore-summary">{changeSummary}</p>}
      <p>{t('history.restore.note')}</p>
      {error && <p role="alert">{error.message}</p>}
      <div className="timeline__actions">
        <button type="button" className="button" disabled={busy} onClick={() => {
          setBusy(true)
          attempt.current = new AbortController()
          void restoreVersion(id, model, snapshot, attempt.current.signal).catch(reason => {
            setError(reason instanceof Error ? reason : new Error('Could not restore this version.'))
            setBusy(false)
          })
        }}>{busy ? 'Restoring…' : error instanceof RestoreWriteError ? 'Retry restore' : 'Confirm restore'}</button>
        {error instanceof RestoreWriteError && (
          <button className="button" type="button" disabled={busy} onClick={() => downloadDiagram(snapshot, label)}>Download selected version</button>
        )}
        <button ref={cancelRef} type="button" className="button" disabled={busy} onClick={() => { setConfirm(false); setError(null) }}>Cancel</button>
      </div>
    </div>
  )
}
