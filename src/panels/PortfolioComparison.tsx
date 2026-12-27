import { useRef, useState } from 'react'
import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'
import { downloadBlob } from '../io/importExport.ts'
import type { portfolioReport } from '../io/portfolio.ts'
import { historyText, portfolioHistory } from '../io/portfolioHistory.ts'
import { PortfolioHistory } from './PortfolioHistory.tsx'
import { portfolioBrief } from '../io/portfolioBrief.ts'
import { comparePortfolio, readPortfolioSnapshot, type PortfolioSnapshot } from '../io/portfolioSnapshot.ts'

export function PortfolioComparison({ current, valid }: { current: () => ReturnType<typeof portfolioReport>; valid: boolean }) {
  const [preview, setPreview] = useState(false)
  const [reports, setReports] = useState<PortfolioSnapshot[]>([])
  const [selected, select] = useState(0)
  const earlier = reports[selected] ?? null
  const [notice, setNotice] = useState('')
  const generation = useRef(0)

  async function load(files: File[] = []) {
    const id = ++generation.current
    setReports([])
    select(0)
    setNotice('')
    if (!files.length) return
    if (files.length > 12 || files.some(f => f.size > MAX_RESOURCE_FILE_BYTES) || files.reduce((n, f) => n + f.size, 0) > 20 * 1024 * 1024) {
      setNotice('Choose up to 12 reports, at most 5 MiB each and 20 MiB in total.')
      return
    }
    setNotice('Reading report…')
    try {
      const snapshots: PortfolioSnapshot[] = []
      for (const file of files) {
        const text = await file.text()
        if (id !== generation.current) return
        const snapshot = readPortfolioSnapshot(JSON.parse(text))
        if (!snapshot) throw new Error()
        snapshots.push(snapshot)
      }
      setReports(snapshots.sort((a, b) => Date.parse(b.scannedAt) - Date.parse(a.scannedAt)))
      setNotice('')
    } catch {
      if (id === generation.current) setNotice(files.length === 1
        ? 'Could not read this file. Choose a JSON report from Download shown rows.'
        : 'Could not read all selected files. Choose JSON reports from Download shown rows.')
    }
  }
  const report = earlier || preview ? current() : null
  const latest = earlier && report && readPortfolioSnapshot(report)
  const history = latest && reports.length > 1 ? portfolioHistory(reports, latest) : null
  const historyError = history && 'error' in history ? history.error : ''
  const result = historyError ? null : earlier && latest && comparePortfolio(earlier, latest)
  const unavailable = !!notice || !!historyError || (!!earlier && (!latest || (!!result && 'error' in result)))
  const brief = preview && valid && report?.systems.length ? portfolioBrief(report, earlier, result)
    + (history && !('error' in history) ? '\n' + historyText(history) : '') : ''
  return (<>
    <details>
      <summary>Compare earlier report</summary>
      <p className="dialog__text">Choose up to 12 JSON reports from the same device or workspace for a history, up to 5 MiB each and 20 MiB total. Files stay in this browser. Systems match by exact, unique name. A rename can appear as two unmatched systems.</p>
      <div className="portfolio__actions">
        <label className="field">Earlier portfolio report
          <input className="text-input" type="file" multiple name="portfolio-baseline" accept=".json,application/json" onChange={event => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            if (files.length) void load(files)
          }} />
        </label>
        {(earlier || notice) && <button type="button" className="button" onClick={() => void load()}>Clear comparison</button>}
      </div>
      <div role="status">
        {(notice || historyError) && <p>{notice || historyError}</p>}
        {earlier && !latest && <p>Could not read the current scan. Refresh and try again.</p>}
        {result && 'error' in result && <p>{result.error}</p>}
      </div>
      {history && !('error' in history) && <>
        <PortfolioHistory history={history} />
        <label className="field">Compare current scan with
          <select name="history-baseline" className="text-input" value={selected} onChange={event => select(Number(event.target.value))}>
            {reports.map((scan, i) => <option key={scan.scannedAt} value={i}>{new Date(scan.scannedAt).toISOString()}</option>)}
          </select>
        </label>
        <p className="share__note">Details below compare just these two dates. They may cover more systems than the history.</p>
      </>}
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
        <button type="button" className="button" disabled={unavailable}
          onClick={() => downloadBlob(new Blob([brief], { type: 'text/plain;charset=utf-8' }), 'portfolio-brief.txt')}>Download brief</button>
        {unavailable && <p className="share__note">Load valid reports or clear the comparison before downloading.</p>}
      </> : <p>{valid ? 'Select at least one system.' : 'Enter a positive traffic target.'}</p>}
    </details>
  </>)
}
