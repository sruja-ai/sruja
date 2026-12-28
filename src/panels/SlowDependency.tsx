import { memo, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ModelEdge } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { connectedCalls, slowDependencyOf, withinDeadline, type TimeoutTrace } from '../rules/slowDependency.ts'
import { Dialog } from './Dialog.tsx'
import { EvidenceLine } from './EvidenceLine.tsx'
import './slowDependency.css'

const reasonFor = {
  units: 'Trace stopped. The timeout unit must be milliseconds.',
  semantics: 'Trace stopped. Retries must count only calls after the first attempt.',
  deadline: 'Trace stopped. The deadline must be a whole number of milliseconds, zero or more.',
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
            <Scenario edge={edge} trace={result} />
          ) : <p role="status">{result.status === 'no-timeout'
            ? 'A timeout of 0 disables the timer. There is no finite timeout to compare.'
            : reasonFor[result.reason]}</p>}
          <Sources edge={edge} />
          <p>Preview only. Your drawing stays unchanged.</p>
        </div>
      </Dialog>, document.body)}
  </>
}

const labels = { interaction: 'Interaction', call: 'Call', retries: 'Retries', timeoutMs: 'Timeout', deadlineMs: 'Deadline', '': 'Connection' }

function Sources({ edge }: { edge: ModelEdge }) {
  if (!edge.evidence) return null
  return Object.entries(labels).map(([key, label]) => {
    const entry = edge.evidence?.[key]
    return entry && <div key={key}>{label} <EvidenceLine entry={entry} what={label} /></div>
  })
}

const Connections = memo(function Connections({ edge, total }: { edge: ModelEdge; total: number }) {
  const model = useDiagram(state => state.model)
  const names = new Map(model.nodes.map(node => [node.id, node.name]))
  return <details>
    <summary>Possible callers and downstream calls</summary>
    <p>Each line shows one call with its own retries. The drawing does not say which calls run together. Times are separate.</p>
    {(['callers', 'callees'] as const).map(direction => {
      const { hops, truncated } = connectedCalls(edge, model.edges, direction)
      return <section key={direction}>
        <strong>{direction === 'callers' ? 'Possible callers' : 'Downstream calls'}</strong>
        {!hops.length && <p>None drawn.</p>}
        {hops.map(({ edge: hop, result, loop }) => <div key={hop.id}>
          {names.get(hop.from) ?? hop.from} → {names.get(hop.to) ?? hop.to} · {loop
            ? 'Loop. Trace stops before repeating a block.'
            : result.status === 'known' ? <>
              {result.attempts} × {duration(result.perAttemptTimeoutMs)} = {duration(result.totalTimeoutOnlyMs)} before other limits.
              {hop.props.deadlineMs != null && ' Separate deadline. Trace stops here.'}
              {direction === 'callers' && hop.to === edge.from && result.perAttemptTimeoutMs < total &&
                ' This caller could stop waiting first. Cancellation may not propagate.'}
            </> : result.status === 'no-timeout' ? 'Timer disabled. Trace stops here.' : reasonFor[result.reason]}
          <Sources edge={hop} />
        </div>)}
        {truncated && <p>Trace limited to the first {hops.length} connections.</p>}
      </section>
    })}
  </details>
})

function Scenario({ edge, trace }: { edge: ModelEdge; trace: TimeoutTrace }) {
  const [draft, setDraft] = useState('')
  const recorded = typeof edge.props.deadlineMs === 'number' ? edge.props.deadlineMs : null
  const input = draft.trim()
  const valid = !input || (/^\d+$/.test(input) && Number.isSafeInteger(Number(input)))
  const limit = input ? Math.min(Number(input), recorded ?? Infinity) : recorded
  const alternative = slowDependencyOf({ props: { ...edge.props, retries: trace.attempts === 1 ? 3 : 0 } })
  const current = withinDeadline(trace, valid ? limit : recorded)
  const other = alternative.status === 'known' && valid ? withinDeadline(alternative, limit) : null
  return <>
    <p>First call + {trace.attempts - 1} {trace.attempts === 2 ? 'retry' : 'retries'}. Assume each attempt runs until timeout or cancellation.</p>
    <div className="slow-hop__total">
      <strong>{duration(current.elapsed)}{current.stopped && ' with deadline'}</strong>
      <span>{trace.attempts} {trace.attempts === 1 ? 'attempt' : 'attempts'} × {duration(trace.perAttemptTimeoutMs)}
        {current.stopped && ` = ${duration(trace.totalTimeoutOnlyMs)} before cancellation`}</span>
    </div>
    <label className="field">
      <span className="field__label">Time left until the end-to-end deadline (ms)</span>
      <input name="scenarioDeadlineMs" autoComplete="off" className="text-input" inputMode="numeric" value={draft} placeholder="Optional" aria-invalid={!valid}
        onChange={event => setDraft(event.target.value)} />
    </label>
    {recorded !== null && <p>Recorded deadline of {duration(recorded)}. The earlier limit applies.</p>}
    {!valid ? <p role="alert">Enter whole milliseconds, zero or more, or clear the field.</p> : <>
      {limit !== null && <p role="status">Assuming cancellation at {duration(limit)} and no backoff, {current.attempts} {current.attempts === 1 ? 'attempt starts' : 'attempts start'}.
        {current.stopped ? ' The deadline stops the trace.' : ' All attempts fit.'}</p>}
      {current.attempts > 0 && <Attempts key={[trace.attempts, trace.perAttemptTimeoutMs, limit].join('/')}
        attempts={current.attempts} timeout={trace.perAttemptTimeoutMs} total={current.elapsed} />}
      {other ? <p>
        <strong>{trace.attempts === 1 ? 'With three retries' : 'With zero retries'}, {other.attempts} {other.attempts === 1 ? 'attempt takes' : 'attempts take'} {duration(other.elapsed)}.</strong>{' '}
        Skipping retries can shorten the wait but removes a chance to recover from a temporary outage. Could a retry repeat the same operation twice?
      </p> : <p>The comparison is too large to calculate reliably.</p>}
    </>}
    <p>Only this connection is timed. Backoff can add time. Cancellation or a circuit breaker can stop attempts early.</p>
    <Connections edge={edge} total={current.elapsed} />
  </>
}

function Attempts({ attempts, timeout, total }: { attempts: number; timeout: number; total: number }) {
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

  // Render a small window even for diagrams with very large retry counts.
  const start = Math.max(1, Math.min(step - 2, attempts - 4))
  return <>
    <ol className="slow-hop__steps" start={start} aria-label="Attempts">
      {Array.from({ length: Math.min(attempts, 5) }, (_, index) => {
        const n = start + index
        return <li key={n} aria-current={n === step ? 'step' : undefined}>
          <span>{n === 1 ? 'First call' : `Retry ${n - 1}`}</span>
          <span>{duration(Math.min(n * timeout, total))} elapsed</span>
        </li>
      })}
    </ol>
    {attempts > 1 && <>
      <div className="slow-hop__controls">
        <button type="button" className="button" disabled={step === 1} onClick={() => { setPlaying(false); setStep(step - 1) }}>Previous</button>
        <button type="button" data-first className="button button--primary" onClick={() => { if (last) setStep(1); setPlaying(!playing) }}>{playing ? 'Pause' : last ? 'Replay' : 'Play'}</button>
        <button type="button" className="button" disabled={last} onClick={() => { setPlaying(false); setStep(step + 1) }}>Next</button>
      </div>
      <span role="status">Attempt {step} of {attempts} · {duration(Math.min(step * timeout, total))} elapsed</span>
    </>}
  </>
}
