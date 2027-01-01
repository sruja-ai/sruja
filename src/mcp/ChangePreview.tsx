import { useEffect, useState } from 'react'
import { coloursOf } from '../io/exportFile.ts'
import { svgOf } from '../io/exports.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { newBlockerWords } from '../io/proposedChange.ts'
import type { OpenDraft } from './DraftPreview.tsx'
import { prepareReview, type ChangeReview } from './changeReview.ts'

type Plan = Awaited<ReturnType<typeof prepareReview>>
type Preview = Awaited<ReturnType<Plan['preview']>>

export function ChangePreview({ review, recheck, open }: {
  review: ChangeReview; recheck: () => Promise<boolean>; open: OpenDraft
}) {
  const [plan, setPlan] = useState<Plan>()
  const [selected, setSelected] = useState(new Set<number>())
  const [preview, setPreview] = useState<Preview>()
  const [issue, setIssue] = useState('')
  const [saving, setSaving] = useState(false)
  const { name, version, change } = review
  useEffect(() => {
    let active = true
    void prepareReview(review).then(result => {
      if (!active) return
      setPlan(result)
      setSelected(new Set(result.edits.keys()))
    }, () => { if (active) setIssue('Cannot apply this proposal safely. Check the original system, IDs and references.') })
    return () => { active = false }
  }, [review])
  useEffect(() => {
    if (!plan) return
    let active = true
    void plan.preview(selected).then(result => {
      if (active) setPreview(result)
    }, () => { if (active) setIssue('These edits cannot be applied together. Check connection endpoints and references.') })
    return () => { active = false }
  }, [plan, selected])
  async function keep(download: boolean) {
    if (!plan || !preview || saving || !selected.size) return
    setSaving(true)
    try {
      if (!await recheck()) throw new Error()
      const copy = plan.copy(preview.next)
      if (download) downloadDiagram(copy, change.title)
      else open({ model: copy, title: change.title })
    } catch {
      setIssue('Could not verify the original version and your access. Reopen the link or ask for a fresh proposal.')
    } finally { setSaving(false) }
  }
  return <section>
    <h2>{change.title}</h2>
    <p>Based on {name} · version {version}</p>
    <p>{change.proposal}</p>
    {change.sources?.length ? <details><summary>Unverified sources ({change.sources.length})</summary>
      <ul>{change.sources.map((source, i) => <li key={i}>{source}</li>)}</ul></details> : null}
    {change.questions?.map((question, i) => <p key={i}>{question}</p>)}
    {plan && <fieldset className="draft-checks" disabled={saving}>
      <legend>Edits to keep</legend>
      {plan.edits.map((label, i) => <label key={i}><span><input name="proposal-edit" type="checkbox" checked={selected.has(i)} onChange={() => {
        const next = new Set(selected)
        if (next.has(i)) next.delete(i)
        else next.add(i)
        setIssue('')
        setPreview(undefined)
        setSelected(next)
      }} /> {label}</span></label>)}
    </fieldset>}
    {issue && <p role="alert">{issue}</p>}
    {preview && plan && <>
      <img className="draft-preview" alt="Diagram with selected edits" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgOf(preview.next, plan.packs, { look: 'light', scale: 1 }, coloursOf('light')))} />
      <p role="status">{[newBlockerWords(preview.effect) || 'no new blockers', `${preview.effect.worsened} worsened`, `${preview.effect.unverified} checks lost coverage`].join(' · ')}</p>
      {preview.blockers.length > 0 && <details>
        <summary>Review all blocking questions ({preview.blockers.length})</summary>
        {preview.blockers.map((b, i) => <p key={i}><strong>{b.question}</strong> {b.targets} — {b.why}</p>)}
      </details>}
      <p>This copy includes the selected diagram’s original contents and a proposal note with any source citations. Check the sources before sharing. Nothing is published or approved.</p>
      <div className="mcp-actions">
        <button type="button" className="button" disabled={saving || !selected.size} onClick={() => void keep(true)}>Download JSON</button>
        <button type="button" className="button button--primary" disabled={saving || !selected.size} onClick={() => void keep(false)}>Open as a copy</button>
      </div>
    </>}
  </section>
}
