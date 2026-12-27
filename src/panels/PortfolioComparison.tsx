import { useRef, useState } from 'react'
import { downloadBlob } from '../io/importExport.ts'
import type { portfolioReport } from '../io/portfolio.ts'
import { portfolioBrief } from '../io/portfolioBrief.ts'
import { comparePortfolio, readPortfolioSnapshot, type PortfolioSnapshot } from '../io/portfolioSnapshot.ts'

export function PortfolioComparison({ current, valid }: { current: () => ReturnType<typeof portfolioReport>; valid: boolean }) {
  const [preview, setPreview] = useState(false)
  const [earlier, setEarlier] = useState<PortfolioSnapshot | null>(null)
  const [notice, setNotice] = useState('')
  const generation = useRef(0)

  async function load(file?: File) {
    const id = ++generation.current
    setEarlier(null)
    setNotice('')
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      setNotice('Choose a JSON report up to 5 MiB.')
      return
    }
    setNotice('Reading report…')
    try {
      const text = await file.text()
      if (id !== generation.current) return
      const snapshot = readPortfolioSnapshot(JSON.parse(text))
      if (!snapshot) throw new Error()
      setEarlier(snapshot)
      setNotice('')
    } catch {
      if (id === generation.current) setNotice('Could not read this file. Choose a JSON report from Download shown rows.')
    }
  }
  const report = earlier || preview ? current() : null
  const latest = earlier && report && readPortfolioSnapshot(report)
  const result = earlier && latest && comparePortfolio(earlier, latest)
  const brief = preview && valid && report?.systems.length ? portfolioBrief(report, earlier, result) : ''
  return (<>
    <details>
      <summary>Compare earlier report</summary>
      <p className="dialog__text">Choose a JSON report from the same device or workspace. The file stays in this browser. Systems match by exact, unique name. A rename can appear as two unmatched systems.</p>
      <div className="portfolio__actions">
        <label className="field">Earlier portfolio report
          <input className="text-input" type="file" name="portfolio-baseline" accept=".json,application/json" onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void load(file)
          }} />
        </label>
        {(earlier || notice) && <button type="button" className="button" onClick={() => void load()}>Clear comparison</button>}
      </div>
      <div role="status">
        {notice && <p>{notice}</p>}
        {earlier && !latest && <p>Could not read the current scan. Refresh and try again.</p>}
        {result && 'error' in result && <p>{result.error}</p>}
      </div>
      {earlier && result && !('error' in result) && <>
        <p role="status">{result.changes.length} changed · {result.matched} matched since {new Date(earlier.scannedAt).toLocaleString()}</p>
        {result.partial && <p className="share__note is-warning">At least one scan is incomplete. Lower counts may reflect missing data.</p>}
        {result.filtered && <p className="share__note is-warning">Only selected rows are compared. Filters can hide matching systems.</p>}
        {result.ambiguous.length > 0 && <p>Duplicate or blank names skipped · {result.ambiguous.join(', ')}</p>}
        {result.earlierOnly.length > 0 && <p>Only in earlier report · {result.earlierOnly.join(', ')}</p>}
        {result.currentOnly.length > 0 && <p>Only in current selection · {result.currentOnly.join(', ')}</p>}
        {result.changes.map(change => (
          <section className="portfolio__drawing" key={change.name}>
            <strong>{change.name}</strong>
            {change.details.map(detail => <p key={detail}>{detail}</p>)}
          </section>
        ))}
      </>}
    </details>
    <details onToggle={event => setPreview(event.currentTarget.open)}>
      <summary>Leadership brief</summary>
      <p className="share__note">Totals for the selection, without names or links. Load an earlier report above to include trends. Review the counts before sharing, especially for small groups.</p>
      {brief ? <>
        <pre className="portfolio__brief">{brief}</pre>
        <button type="button" className="button" disabled={!!notice}
          onClick={() => downloadBlob(new Blob([brief], { type: 'text/plain;charset=utf-8' }), 'portfolio-brief.txt')}>Download brief</button>
        {notice && <p className="share__note">Finish loading or clear the comparison before downloading.</p>}
      </> : <p>{valid ? 'Select at least one system.' : 'Enter a positive traffic target.'}</p>}
    </details>
  </>)
}
