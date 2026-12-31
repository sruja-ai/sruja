import { useEffect, useRef, useState } from 'react'
import { checkPathText } from '../io/assistantPrompt.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { PersonCheck } from '../panels/PersonCheck.tsx'
import { checkSite, explainPath } from './explanation.ts'

export function Explanation({ types, labels }: { types: string[]; labels: string[] }) {
  const [open, setOpen] = useState(false)
  const [site, setSite] = useState('')
  const [proof, setProof] = useState<string | null>(null)
  const [answer, setAnswer] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const preview = checkPathText(types, labels)
  if (!sharingOn() || !preview) return null

  function cancel() {
    active.current?.abort()
    active.current = null
    setOpen(false)
    setBusy(false)
    setSite('')
    setProof(null)
    setNotice('')
  }

  async function run(approved: boolean) {
    if (active.current || (approved && !proof)) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setNotice('')
    try {
      if (approved && proof) {
        const text = await explainPath({ types, labels, proof }, controller.signal)
        if (!controller.signal.aborted) setAnswer(text)
      } else {
        const key = await checkSite(controller.signal)
        if (!controller.signal.aborted) setSite(key)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      setSite('')
      setProof(null)
      setNotice(error instanceof Error && error.message === 'quota'
        ? 'AI request limit reached. You can still use the local findings and diagram.'
        : 'AI analysis is unavailable. Your local findings and diagram are still available.')
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }

  if (answer) return <div className="ac-next" role="status">
    <h2>OpenAI analysis</h2>
    <pre>{answer}</pre>
    <small>Check these suggestions against your deployment. The diagram is unchanged.</small>
  </div>
  if (!open) return <button onClick={() => setOpen(true)}>Preview optional AI analysis</button>
  return <div className="ac-next">
    <h2>Review what goes to OpenAI</h2>
    <pre>{preview}</pre>
    <p>OpenAI receives these component types and connections through Sruja. Names, URLs and file contents stay out of the analysis.</p>
    <small>Verify with Cloudflare first. You choose whether to send the path afterward.</small>
    {notice && <p role="status">{notice}</p>}
    {site && !busy && <PersonCheck site={site} action="architecture_check" onProof={setProof} askAgain={0} />}
    {busy ? <p role="status">{site ? 'Analyzing this path…' : 'Checking availability…'}</p>
      : site ? <button disabled={!proof} onClick={() => void run(true)}>Send this path to OpenAI</button>
        : <button onClick={() => void run(false)}>Verify with Cloudflare</button>}
    {' '}<button onClick={cancel}>Cancel</button>
  </div>
}
