import { useEffect, useState } from 'react'
import { queuedProgress, writeProgress, type OfflineProgress } from '../io/offlineProgress.ts'
import { notifyQueue, progressScope, queueEvent } from '../io/progressJournal.ts'
import { copyText } from '../io/systemClipboard.ts'

type Props = { uid: string; busy: boolean; open: (id: string) => void }

/** IndexedDB may still have edits for a plan no longer listed on the service. */
export function OfflineEdits({ uid, busy, open }: Props) {
  const scope = progressScope(uid)
  const [rows, setRows] = useState<OfflineProgress[]>([])
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState('')
  useEffect(() => {
    let request = 0
    function load() {
      const current = ++request
      void queuedProgress(scope, () => {
        if (current === request) setNotice('Some device edits could not be read and have been left untouched.')
      }).then(records => {
        if (current === request) setRows(records)
      }).catch(() => {
        if (current === request) setNotice('Offline edits are unavailable. Check browser storage.')
      })
    }
    load()
    window.addEventListener(queueEvent, load)
    window.addEventListener('focus', load)
    return () => {
      request++
      window.removeEventListener(queueEvent, load)
      window.removeEventListener('focus', load)
    }
  }, [scope])

  async function discard(row: OfflineProgress) {
    const cleared = await writeProgress(scope, row.id, row.token, null).catch(() => false)
    setConfirm('')
    setNotice(cleared ? 'Device edits removed. The account plan is unchanged.' : 'The saved edits changed or could not be removed.')
    notifyQueue()
  }

  return <>
    {rows.length > 0 && <details className="plan-history">
      <summary>Pending edits on this device ({rows.length})</summary>
      <p>Open a plan to review conflicts. Copy your edits here if the plan is unavailable.</p>
      {rows.map(row => {
        const before = new Map(row.base.items.map(item => [item.key, item.status]))
        const lines = row.items.filter(item => item.status !== before.get(item.key))
          .map(item => item.item + ' · ' + (item.status || 'Unspecified'))
        return <section key={row.token}>
          <strong>{new Date(row.at).toLocaleString()} · {row.id.slice(0, 8)}</strong>
          {lines.map((line, index) => <p key={index}>{line}</p>)}
          <div className="target-tools">
            {confirm === row.token ? <>
              <p>Discard these device edits? This cannot undo an update already sent.</p>
              <button className="button" type="button" onClick={() => setConfirm('')}>Cancel</button>
              <button className="button" type="button" disabled={busy} onClick={() => void discard(row)}>Discard device edits</button>
            </> : <>
              <button className="button" type="button" disabled={busy} onClick={() => open(row.id)}>Review plan</button>
              <button className="button" type="button" onClick={() => void copyText(lines.join('\n')).then(ok =>
                setNotice(ok ? 'Edits copied.' : 'Could not copy edits.'))}>Copy edits</button>
              <button className="button" type="button" disabled={busy} onClick={() => setConfirm(row.token)}>Discard…</button>
            </>}
          </div>
        </section>
      })}
    </details>}
    {notice && <p role="status">{notice}</p>}
  </>
}
