import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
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
  if (model !== base.model || id !== base.id) return <p role="alert">The diagram changed. Reopen the assessment to start again.</p>
  const rows = areas.map(area => {
    const records = notes[area.name] ?? []
    return { ...area, ...assess(area, records), records }
  })
  function update(key: string, records: string[]) {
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
    <p>Designed means at least one example is drawn. Later stages are self-reported.</p>
    <details>
      <summary>How the stages work</summary>
      <p>Concept → Designed → Reviewed → Validated → Operationally verified</p>
      <p>Each area starts at Concept. A drawing can be incomplete. Cite a review, then a test or code check, then a runtime observation. Sruja does not verify citations, confirm assumptions or approve a version. Counts can overlap.</p>
    </details>
    <p>Copy the assessment before closing. Your entries are temporary.</p>
    {rows.map(row => <article key={row.name} aria-label={row.name}>
      <h3>{row.name} <span>{row.stage}</span></h3>
      <p>{row.summary}</p>
      {!!row.details.length && <details>
        <summary>Inspect design evidence</summary>
        <ul>{row.details.map(({ label, detail }, i) => <li key={i}><strong>{label}</strong> · {detail}</li>)}</ul>
      </details>}
      {row.records.map((record, i) => <p key={i}><strong>{milestones[i]!.stage} (self-reported)</strong> · {record}</p>)}
      <p><strong>Next step</strong> · {row.next}</p>
      {row.designed && row.count < milestones.length && <RecordStage key={row.count} stage={milestones[row.count]!.stage}
        submit={value => update(row.name, [...row.records, value])} />}
      {row.count > 0 && <button className="button" type="button" onClick={() => update(row.name, row.records.slice(0, -1))}>Undo last stage</button>}
    </article>)}
    <button className="button" type="button" onClick={() => void copy()}>Copy assessment</button>
    <span role="status">{notice}</span>
  </div>
}

function RecordStage({ stage, submit }: { stage: string; submit: (value: string) => void }) {
  const [value, setValue] = useState('')
  return <details>
    <summary>Record evidence for {stage}</summary>
    <label>Evidence reference and outcome
      <textarea name="evidence" className="text-input" rows={3} maxLength={1200} value={value} onChange={event => setValue(event.target.value)} />
    </label>
    <button type="button" className="button" disabled={!value.trim()} onClick={() => submit(value.trim())}>Report {stage}</button>
  </details>
}
