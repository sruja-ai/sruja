import { useState } from 'react'
import { agentBrief, agentDraft } from '../io/agentBrief.ts'
import type { AssistantIntent } from '../io/assistantPrompt.ts'
import { Preview, type OpenDraft } from '../mcp/DraftPreview.tsx'

type Props = {
  intent: AssistantIntent
  question: string
  context: string
  ready: boolean
  current: () => boolean
  open: OpenDraft
}

export function AgentHandoff({ intent, question, context, ready, current, open }: Props) {
  const [snapshot, setSnapshot] = useState('')
  const [manual, setManual] = useState(false)
  const [pasted, setPasted] = useState('')
  const [changed, setChanged] = useState(false)
  const prompt = agentBrief(intent, question, context)
  const stale = snapshot !== prompt || !ready || changed
  const draft = agentDraft(pasted)
  function copy() {
    if (!ready || !current()) { setChanged(true); return }
    setChanged(false)
    if (stale) setPasted('')
    setSnapshot(prompt)
    setManual(false)
    if (!navigator.clipboard) setManual(true)
    else void navigator.clipboard.writeText(prompt).catch(() => setManual(true))
  }
  return <div className="assistant__form">
    {!changed && <details className="assistant__preview">
      <summary>Preview full prompt ({prompt.length} characters)</summary>
      <pre tabIndex={0}>{prompt}</pre>
    </details>}
    <button type="button" className="button button--primary" disabled={!ready} onClick={copy}>Copy prompt</button>
    {(changed || (snapshot && stale)) && <p role="alert">The prompt or its context changed. Refresh the context if needed, then copy again.</p>}
    {snapshot && !stale && <>
      {manual && <label>Copy this prompt manually<textarea name="manual-prompt" readOnly value={snapshot} rows={4} onFocus={e => e.target.select()} /></label>}
      <p role="status">Paste the prompt into your Claude or Codex session. {intent === 'ask' ? 'Read the answer there.' : 'Bring the JSON reply back here.'}</p>
      {intent === 'draft' && <>
        <label>Paste proposal JSON
          <textarea name="agent-proposal" autoComplete="off" spellCheck={false} rows={4} value={pasted} onChange={event => setPasted(event.target.value)} />
        </label>
        {pasted && !draft && <p role="alert">Paste one Sruja JSON object up to 32,000 characters. Check the block IDs and omit URLs. Sources must look like src/orders.ts:42.</p>}
        {draft && <div className="mcp-page"><Preview key={pasted} draft={draft} open={open}
          canKeep={async () => {
            if (current()) return true
            setChanged(true)
            return false
          }} /></div>}
      </>}
    </>}
  </div>
}
