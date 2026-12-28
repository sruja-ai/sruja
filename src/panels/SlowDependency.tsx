import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ModelEdge } from '../model/types.ts'
import { slowDependencyOf } from '../rules/slowDependency.ts'
import { Dialog } from './Dialog.tsx'
import { EvidenceLine } from './EvidenceLine.tsx'
import './slowDependency.css'

const reasonFor = {
  async: 'The caller does not wait for a reply. The trace stops here.',
  unspecified: 'Choose how this connection works before tracing a timeout.',
  'timeout-missing': 'Enter a timeout in milliseconds to compare waits.',
  'timeout-invalid': 'The timeout must be a nonnegative number in milliseconds.',
  'retries-missing': 'Enter the retry count. Use zero for a single attempt.',
  'retries-invalid': 'Retries must be a whole number of zero or more.',
  overflow: 'The attempt count or wait is too large to calculate reliably.',
}

function duration(ms: number) {
  return ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`
}

export function SlowDependency({ edge, route }: { edge: ModelEdge; route: string }) {
  const [open, setOpen] = useState(false)
  const result = slowDependencyOf(edge)
  return <>
    <button type="button" className="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>Explore a slow response</button>
    {open && createPortal(
      <Dialog title="Slow response scenario" onClose={() => setOpen(false)}>
        <div className="slow-hop">
          <strong>{route}</strong>
          {result.status === 'known' ? (
            <Attempts key={result.attempts + '/' + result.perAttemptTimeoutMs} {...result} />
          ) : <p role="status">{result.status === 'no-timeout'
            ? 'A timeout of 0 disables the timer. There is no finite timeout to compare.'
            : reasonFor[result.reason]}</p>}
          {(['retries', 'timeoutMs'] as const).map(key => {
            const entry = edge.evidence?.[key]
            const label = key === 'retries' ? 'Retries' : 'Timeout'
            return entry && <div key={key}>{label} <EvidenceLine entry={entry} what={label} /></div>
          })}
          {edge.evidence?.[''] && <div>Connection <EvidenceLine entry={edge.evidence['']} what="the connection" /></div>}
          <p>Preview only. Your drawing stays unchanged.</p>
        </div>
      </Dialog>, document.body)}
  </>
}

type Trace = Extract<ReturnType<typeof slowDependencyOf>, { status: 'known' }>

function Attempts({ attempts, perAttemptTimeoutMs: timeout, totalTimeoutOnlyMs: total }: Trace) {
  const [step, setStep] = useState(1)
  const [playing, setPlaying] = useState(false)
  const last = step === attempts
  useEffect(() => {
    if (!playing || last) return
    const timer = setTimeout(() => {
      setStep(step + 1)
      if (step + 1 === attempts) setPlaying(false)
    }, 1500)
    return () => clearTimeout(timer)
  }, [playing, last, step, attempts])

  const alternative = slowDependencyOf({ props: { call: 'sync', timeoutMs: timeout, retries: attempts === 1 ? 3 : 0 } })

  // Render a small window even for diagrams with very large retry counts.
  const start = Math.max(1, Math.min(step - 2, attempts - 4))
  return <>
    <p>First call + {attempts - 1} {attempts === 2 ? 'retry' : 'retries'}. If every attempt times out, the attempts alone take</p>
    <div className="slow-hop__total">
      <strong>{duration(total)}</strong>
      <span>{attempts} {attempts === 1 ? 'attempt' : 'attempts'} × {duration(timeout)}</span>
    </div>
    <ol className="slow-hop__steps" start={start} aria-label="Attempts">
      {Array.from({ length: Math.min(attempts, 5) }, (_, index) => {
        const n = start + index
        return <li key={n} aria-current={n === step ? 'step' : undefined}>
          <span>{n === 1 ? 'First call' : `Retry ${n - 1}`}</span>
          <span>{duration(n * timeout)} elapsed</span>
        </li>
      })}
    </ol>
    {attempts > 1 && <>
      <div className="slow-hop__controls">
        <button type="button" className="button" disabled={step === 1} onClick={() => { setPlaying(false); setStep(step - 1) }}>Previous</button>
        <button type="button" data-first className="button button--primary" onClick={() => { if (last) setStep(1); setPlaying(!playing) }}>{playing ? 'Pause' : last ? 'Replay' : 'Play'}</button>
        <button type="button" className="button" disabled={last} onClick={() => { setPlaying(false); setStep(step + 1) }}>Next</button>
      </div>
      <span role="status">Attempt {step} of {attempts} · {duration(step * timeout)} elapsed</span>
    </>}
    {alternative.status === 'known' && <p>
      <strong>{attempts === 1 ? 'With three retries' : 'With zero retries'}, {alternative.attempts} {alternative.attempts === 1 ? 'attempt takes' : 'attempts take'} {duration(alternative.totalTimeoutOnlyMs)}.</strong>{' '}
      {attempts === 1
        ? 'Retries can help after a temporary failure, but they extend the wait.'
        : 'Skipping retries shortens the wait but removes the chance to recover from a temporary failure.'}
      {' '}Could a retry repeat the same operation twice?
    </p>}
    <p>Only this connection is counted. Backoff can add time. A deadline, cancellation or circuit breaker can stop attempts early.</p>
  </>
}
