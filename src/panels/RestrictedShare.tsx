import { useEffect, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { prepareRestricted, restrictedImage, restrictedChange, restrictedEnabled, restrictedList, restrictedUrl, type Restricted } from '../io/restricted.ts'
import { READER_LIMIT } from '../io/shareProtocol.ts'
import { copyText } from '../io/systemClipboard.ts'
import { previewReaders } from './readerPreview.ts'
import './share-people.css'

type Preview = Awaited<ReturnType<typeof prepareRestricted>>

export function RestrictedShare() {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [problem, setProblem] = useState(false)
  useEffect(() => {
    let live = true
    void prepareRestricted().then(value => { if (live) setPreview(value) }, () => { if (live) setProblem(true) })
    return () => { live = false }
  }, [])
  if (problem) return <p className="share__note is-warning" role="alert">Could not prepare this drawing. Check your sign-in and ownership, then reopen Share. Nothing was published.</p>
  if (!preview) return <p role="status">Preparing your restricted preview…</p>
  return <RestrictedAccess preview={preview} initial={preview.target} />
}

export function RestrictedList() {
  const [links, setLinks] = useState<Restricted[]>([])
  const [problem, setProblem] = useState(false)
  useEffect(() => {
    let live = true
    void restrictedEnabled().then(enabled => enabled && live ? restrictedList() : []).then(
      rows => { if (live) setLinks(rows) }, () => { if (live) setProblem(true) },
    )
    return () => { live = false }
  }, [])
  if (problem) return <p role="alert" className="share__note is-warning">Could not load restricted links. Reopen My links to try again.</p>
  if (!links.length) return null
  return <section className="share__roster">
    <h3>Restricted links</h3>
    {links.map(link => <details key={link.id + link.madeAt}>
      <summary>{link.title} · v{link.version} · {link.id}</summary>
      <RestrictedAccess initial={link} onStop={() => setLinks(rows => rows.filter(row => row !== link))} />
    </details>)}
  </section>
}

function RestrictedAccess({ preview, initial, onStop }: { preview?: Preview; initial?: Restricted; onStop?: () => void }) {
  const [link, setLink] = useState(initial)
  const [openedAt] = useState(() => Date.now())
  const [days, setDays] = useState<Restricted['days']>(initial?.days ?? 90)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [retry, setRetry] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [shown, setShown] = useState<{ version: number; image: string }>()
  const published = shown?.version === link?.version && shown !== undefined
  const needsReview = !!link && !published
  async function reviewPicture(current: Restricted) {
    setBusy(true)
    try {
      const saved = await restrictedImage(current.id)
      if (saved.version !== current.version) throw new Error('Version changed')
      setShown({ version: current.version, image: saved.image })
      setNotice('')
    } catch {
      setNotice('Could not confirm this version. Reopen the link to check its current picture.')
    } finally {
      setBusy(false)
    }
  }
  const who = firebaseAuth().current()
  const readers = link?.readers ?? []
  const { emails, skipped, invalid, overflow } = previewReaders(draft, readers.map(email => ({ email })), who?.email)
  const external = (email: string) => email.split('@')[1] !== who?.hd?.toLowerCase()
  const ready = !!emails.length && !invalid.length && !overflow
  const url = link && restrictedUrl(link.id)

  async function run(action: 'publish' | 'add' | 'remove' | 'stop', email?: string) {
    if (busy || (action === 'add' && (!ready || needsReview))) return
    setNotice('')
    setBusy(true)
    let current = link
    try {
      if (preview && (!current || action === 'publish')) {
        current = await preview.publish(days)
        setLink(current)
        setShown({ version: current.version, image: preview.image })
        if (action === 'publish') {
          setNotice('Restricted drawing updated.')
          return
        }
      }
      if (!current || action === 'publish') return
      if (action === 'stop') {
        await restrictedChange(current, 'stop')
        setStopped(true)
        onStop?.()
        return
      }
      const changed = await restrictedChange(current, action, email ? [email] : emails)
      setLink(changed)
      if (action === 'add') {
        setDraft('')
        setRetry(false)
      }
      setNotice(action === 'add' ? 'Viewers added. Send them the restricted link.' : 'Viewer removed.')
    } catch {
      if (current) {
        try {
          const fresh = (await restrictedList()).find(row => row.id === current?.id && row.madeAt === current.madeAt)
          if (fresh) {
            setLink(fresh)
            if (action === 'remove' && email && !fresh.readers.includes(email)) {
              setNotice('Viewer removed.')
              return
            }
            if (action === 'add' && emails.every(address => fresh.readers.includes(address))) {
              setDraft('')
              setRetry(false)
              setNotice('The viewers already have access.')
              return
            }
          } else if (action === 'stop') {
            setStopped(true)
            onStop?.()
            return
          }
        } catch { /* Preserve the confirmed publication and the unconfirmed addresses. */ }
      }
      if (current && action === 'add') {
        setRetry(true)
        setNotice('The link exists. Could not confirm all viewers. Check the list and retry.')
      } else {
        setNotice('Could not confirm the change. Check My links before trying again.')
      }
    } finally {
      setBusy(false)
    }
  }

  if (stopped) return <p role="status">Restricted link stopped.</p>
  return <div className="share__roster restricted-share" aria-busy={busy}>
    <p className="share__note">Only invited Google accounts can view this image. Viewers can keep a copy. Other links stay active.</p>
    {link && url && <>
      <strong>{link.title} · v{link.version} · until {link.expiresAt.slice(0, 10)}</strong>
      <label className="field"><span className="field__label">Restricted link</span>
        <input name="restricted-url" className="text-input" readOnly value={url} onFocus={event => event.target.select()} />
      </label>
      <div className="share__roster-row">
        <button className="button" type="button" disabled={busy} onClick={() => void copyText(url).then(ok => setNotice(ok ? 'Copied. Send the link to your viewers.' : 'Select and copy the restricted link above.'))}>Copy restricted link</button>
        <span className="share__note">No email is sent.</span>
      </div>
    </>}
    <div className="share__roster-row"><strong>{who?.email}</strong> Owner</div>
    {readers.map(email => <div className="share__roster-row" key={email}>
      <span>{email} · Viewer {external(email) && <strong>· External</strong>}</span>
      <button type="button" className="text-button" disabled={busy} aria-label={'Remove ' + email} onClick={() => void run('remove', email)}>Remove</button>
    </div>)}
    {preview && (!link || (initial && !draft.trim() && link.version === initial.version)) && <>
      <strong>{link ? 'Local preview for the next update · ' : ''}{preview.title}</strong>
      <img src={preview.image} alt="Preview of the restricted drawing" />
      <p className="share__note">Just this drawing, without linked diagrams, comments or Workspace history. We can read the image.</p>
      <label className="field"><span className="field__label">Link expires on {new Date(openedAt + days * 86400000).toISOString().slice(0, 10)} UTC</span>
        <select name="restricted-days" disabled={busy} value={days} onChange={event => setDays(Number(event.target.value) as Restricted['days'])}>
          {[30,90,365].map(n => <option key={n} value={n}>{n} days from publication</option>)}
        </select>
      </label>
      {link && initial && link.revision !== initial.revision && <p className="share__note">Reopen Share to confirm the new viewer list before updating the drawing.</p>}
      {link && initial && <button className="button" type="button" disabled={busy || !!draft.trim() || link.revision !== initial?.revision} onClick={() => void run('publish')}>Update restricted link</button>}
    </>}
    <label className="field">
      <span className="field__label">Add viewers by Google sign-in email</span>
      <textarea name="restricted-emails" maxLength={32000} className="text-input share__members" rows={2} disabled={busy} placeholder="Separate email addresses with commas" value={draft} onChange={event => {
        setDraft(event.target.value)
        setNotice('')
        setRetry(false)
      }} />
    </label>
    {!!invalid.length && <p className="share__note is-warning">Check these addresses and leave out your own email · {invalid.join(', ')}</p>}
    {overflow && <p className="share__note is-warning">A restricted link allows up to {READER_LIMIT} viewers.</p>}
    {!!skipped && <p className="share__note">{skipped} already listed or repeated</p>}
    {ready && <div>
      {emails.some(external) && <p className="share__note is-warning">People outside your Workspace will see the published image and future updates.</p>}
      {emails.map(email => <div key={email}>{email} {external(email) && <strong>· External</strong>}</div>)}
    </div>}
    {!link && <p className="share__note">No email is sent. Copy the link after publishing and send it yourself.</p>}
    {ready && link && published && <>
      <strong>Viewers will see this published picture · v{link.version}</strong>
      <img src={shown.image} alt="Published picture for invited viewers" />
    </>}
    {needsReview ? <>
      <p className="share__note">Adding viewers shares the published picture. To publish local changes first, clear the addresses and update the link in Share.</p>
      <button className="button" type="button" disabled={!ready || busy} onClick={() => void reviewPicture(link)}>Review published picture</button>
    </> : <button className="button button--primary" type="button" disabled={!ready || busy} onClick={() => void run('add')}>
      {retry ? 'Retry' : link ? 'Add viewers' : 'Create restricted link and add viewers'}
    </button>}
    <p role="status" className="share__note">{busy ? 'Saving…' : notice}</p>
    {link && (stopping ? <div className="share__roster-row">
      <p>Stop this restricted link for everyone?</p>
      <button className="button" type="button" disabled={busy} onClick={() => setStopping(false)}>Cancel</button>
      <button className="button button--danger" type="button" disabled={busy} onClick={() => void run('stop')}>Confirm stop</button>
    </div> : <button className="text-button" type="button" disabled={busy} onClick={() => setStopping(true)}>Stop restricted link</button>)}
  </div>
}
