import { readCodeReport } from '../io/codeCheckReport.ts'
import type { CodeCheck } from '../io/codeCheck.ts'
import './codeCheck.css'

const labels = {
  supported: 'Code supports this',
  contradicted: 'Code disagrees',
  inconclusive: 'Inconclusive',
}

export function CodeFindings({ text, check }: { text: string; check: CodeCheck }) {
  const findings = readCodeReport(text, check.request, check.targets)
  if (!findings) return <p role="alert">This reply doesn’t match the check. Use plain JSON from this request with one result per item and a file and line for each code claim.</p>
  const priority = { contradicted: 0, inconclusive: 1, supported: 2 }
  return (
    <section className="code-check" aria-label="Code findings">
      <p role="status">Agent findings for this drawing. Check the citations yourself. Nothing has been confirmed or saved.</p>
      {findings.sort((a, b) => priority[a.status] - priority[b.status]).map(item => (
        <article key={item.target}>
          <h3>{labels[item.status]} · <code>{item.target}</code></h3>
          <p>{item.reason}</p>
          {item.file && <code>{item.file}:{item.line}</code>}
          <p className="dialog__text">{item.status === 'contradicted'
            ? 'Check whether the drawing or the implementation needs to change.'
            : item.status === 'inconclusive' ? 'Ask the owner for the missing evidence.'
              : 'Compare the cited code with the claim before confirming it in Properties.'}</p>
        </article>
      ))}
    </section>
  )
}
