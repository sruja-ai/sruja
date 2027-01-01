import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { draftRevision } from '../io/proposedChange.ts'
import { HistoryConflict, maturityHistory, type AssessmentSnapshot } from '../io/maturityHistory.ts'
import { MaturityTimeline, RecentProgress } from './MaturityTimeline.tsx'
import { Dialog } from './Dialog.tsx'
import { assess, dimensions, milestones } from './maturity.ts'
import './maturity.css'

export function MaturityDialog({ close }: { close: () => void }) {
  return createPortal(
    <Dialog title="Architecture maturity" onClose={close} wide>
      <Assessment />
    </Dialog>, document.body,
  )
}

function Assessment() {
  const model = useDiagram(state => state.model)
  const packs = useDiagram(state => state.packs)
  const id = useDiagrams(state => state.id)
  const name = useDiagrams(state => state.name)
  const [base] = useState({ model, id })
  const areas = useMemo(() => dimensions(model, packs), [model, packs])
  const [notes, setNotes] = useState<Record<string, string[]>>({})
  const [notice, setNotice] = useState('')
  const [history, setHistory] = useState<AssessmentSnapshot[]>([])
  const [revision, setRevision] = useState<string>()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const pending = Object.keys(drafts).filter(name => drafts[name]?.trim())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void Promise.all([draftRevision(base.model), maturityHistory(base.id)]).then(([stamp, saved]) => {
      if (!active) return
      setHistory(saved)
      setRevision(stamp)
      const latest = saved[0]
      if (latest?.revision === stamp) setNotes(Object.fromEntries(latest.rows.map(row => [row.name, row.records])))
    }).catch(() => {
      if (active) setError('Local history is unavailable. You can still copy this assessment.')
    })
    return () => { active = false }
  }, [base])
  if (model !== base.model || id !== base.id) return <p role="alert">The diagram changed. Reopen the assessment to start again.</p>
  if (!revision && !error) return <p role="status">Reading local history…</p>
  const rows = areas.map(area => {
    const records = notes[area.name] ?? []
    return { ...area, ...assess(area, records), records }
  })
  const snapshot = rows.map(({ name, designed, summary, records }) => ({ name, designed, summary, records }))
  const latest = history[0]
  const changed = !latest || latest.revision !== revision || JSON.stringify(snapshot) !== JSON.stringify(latest.rows)
  const previous = changed ? latest : history[1]
  async function persist(clear: boolean) {
    if (!revision || busy) return
    setBusy(true)
    setNotice('')
    try {
      const entry = clear ? null : { id: crypto.randomUUID(), revision, at: Date.now(), rows: snapshot }
      const saved = await maturityHistory(id, { expected: latest?.id, entry })
      setHistory(saved)
      setNotice(clear ? 'History removed. The open assessment is now unsaved.' : 'Assessment saved in this browser.')
    } catch (reason) {
      setNotice(reason instanceof HistoryConflict
        ? 'History changed in another tab. Copy your work and reopen the assessment before saving.'
        : 'Could not update local history. Copy your work or retry after checking browser storage.')
    } finally {
      setBusy(false)
    }
  }
  function update(key: string, records: string[]) {
    setDrafts({ ...drafts, [key]: '' })
    setNotes({ ...notes, [key]: records })
    setNotice('')
  }
  async function copy() {
    const text = ['Architecture maturity · ' + name, 'Design inventory and self-reported evidence. No independent verification or approval.',
      ...rows.map(row => [
        row.name + ' — ' + row.stage, row.summary,
        ...row.records.map((record, i) => milestones[i]!.stage + ' (self-reported) — ' + record),
        'Next — ' + row.next,
      ].join('\n')),
    ].join('\n\n')
    setNotice(await copyText(text) ? 'Assessment copied.' : 'Could not copy the assessment.')
  }
  return <div className="maturity">
    <h3>{name}</h3>
    {revision && <p>{changed ? 'Unsaved assessment' : 'Saved ' + new Date(latest!.at).toLocaleString()} · This browser only</p>}
    {latest && latest.revision !== revision && <p>Different revision. Earlier evidence stays in history. Assess this drawing again.</p>}
    {previous && <RecentProgress before={previous.rows} after={snapshot} draft={changed} />}
    <div className="maturity-actions">
      {revision && <button className="button" type="button" disabled={busy || !changed || pending.length > 0} onClick={() => void persist(false)}>Save assessment</button>}
      <button className="button" type="button" disabled={pending.length > 0} onClick={() => void copy()}>Copy assessment</button>
    </div>
    <span role="status">{pending.length ? 'Report or clear the draft evidence for ' + pending.join(', ') + ' before saving or copying.' : notice}</span>
    <p>Anyone using this browser profile can read saved references. Keep secrets out.</p>
    <details>
      <summary>How the stages work</summary>
      <p>Concept → Designed → Reviewed → Validated → Operationally verified</p>
      <p>Designed means at least one example is drawn. Later stages are self-reported. Each area starts at Concept. A drawing can be incomplete. Cite a review, then a test or code check, then a runtime observation. Sruja does not verify citations, confirm assumptions or approve a version. Counts can overlap.</p>
    </details>
    {error && <p role="alert">{error}</p>}
    {revision && <MaturityTimeline key={latest?.id} history={history} revision={revision} busy={busy} clear={() => void persist(true)} />}
    {rows.map(row => <article key={row.name} aria-label={row.name}>
      <h3>{row.name} <span>{row.stage}</span></h3>
      <p>{row.summary}</p>
      {!!row.details.length && <details>
        <summary>Inspect design evidence</summary>
        <ul>{row.details.map(({ label, detail }, i) => <li key={i}><strong>{label}</strong> · {detail}</li>)}</ul>
      </details>}
      {row.records.map((record, i) => <p key={i}><strong>{milestones[i]!.stage}</strong> · {record}</p>)}
      <p><strong>Next step</strong> · {row.next}</p>
      {row.designed && row.count < milestones.length && <RecordStage key={row.count} stage={milestones[row.count]!.stage}
        value={drafts[row.name] ?? ''} setValue={value => { setDrafts({ ...drafts, [row.name]: value }); setNotice('') }} busy={busy}
        submit={value => update(row.name, [...row.records, value])} />}
      {row.count > 0 && <button className="button" type="button" disabled={busy || !!drafts[row.name]?.trim()} onClick={() => update(row.name, row.records.slice(0, -1))}>Undo last stage</button>}
    </article>)}
  </div>
}

function RecordStage({ stage, submit, value, setValue, busy }: {
  stage: string; submit: (value: string) => void; value: string; setValue: (value: string) => void; busy: boolean
}) {
  return <details>
    <summary>Record evidence for {stage}</summary>
    <label>Evidence reference and outcome
      <textarea name="evidence" className="text-input" rows={3} maxLength={1200} value={value} onChange={event => setValue(event.target.value)} />
    </label>
    <button type="button" className="button" disabled={busy || !value.trim()} onClick={() => submit(value.trim())}>Report {stage}</button>
  </details>
}
