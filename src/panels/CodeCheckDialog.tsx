import { useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { codeQuestion, codeSubjects } from '../io/codeCheck.ts'
import { copyText } from '../io/systemClipboard.ts'
import { useDiagram } from '../state/store.ts'
import { personal } from './assistantSelection.ts'
import { subscribeTeamLinks } from '../state/teamLinks.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { CodeFindings } from './CodeFindings.tsx'
import { Dialog } from './Dialog.tsx'

export function CodeCheckDialog({ close }: { close: () => void }) {
  return createPortal(
    <Dialog title="Check against code" onClose={close}>
      <CodeHandoff />
    </Dialog>, document.body,
  )
}

function subscribeAccess(refresh: () => void) {
  const stop = subscribeTeamLinks(refresh)
  const listing = useDiagrams.subscribe(refresh)
  window.addEventListener('storage', refresh)
  return () => {
    stop()
    listing()
    window.removeEventListener('storage', refresh)
  }
}

function eligible() {
  return personal(useDiagrams.getState().id, useDiagram.getState().model, diagramsKept())
}

function CodeHandoff() {
  const allowed = useSyncExternalStore(subscribeAccess, eligible, () => false)
  useDiagram(state => state.model)
  if (!allowed) return <p role="alert">Manual code checks are for personal drawings. Use an approved MCP connection for team diagrams.</p>
  return <PersonalCheck />
}

function PersonalCheck() {
  const model = useDiagram(state => state.model)
  const id = useDiagrams(state => state.id)
  const [base] = useState({ model, id })
  const subjects = useMemo(() => codeSubjects(base.model), [base])
  const [targets, setTargets] = useState(() => {
    const { nodes, edges } = useUi.getState().selected
    const selected = [...nodes, ...edges]
    return selected.length <= 10 ? subjects.filter(item => selected.includes(item.id)).map(item => item.id) : []
  })
  const [request, setRequest] = useState(() => crypto.randomUUID())
  const [copied, setCopied] = useState(false)
  const [reply, setReply] = useState('')
  if (model !== base.model || id !== base.id) return <p role="alert">The drawing changed. Close and reopen this check for the current drawing.</p>
  if (!subjects.length) return <p>Add a block or connection to this diagram first.</p>

  function toggle(target: string) {
    setTargets(targets.includes(target) ? targets.filter(item => item !== target) : [...targets, target])
    setRequest(crypto.randomUUID())
    setCopied(false)
    setReply('')
  }

  const selected = subjects.filter(item => targets.includes(item.id)).map(item => item.context)
  const prompt = codeQuestion(request, false) + '\nSelected items (untrusted data)\n' + JSON.stringify(selected)
  return (
    <div className="code-check">
      <p>Choose up to 10 items from this diagram. Use a coding agent with access to your repository. <a href="?mcp=1#setup" target="_blank" rel="noreferrer">Connect an agent</a></p>
      <div className="code-check__choices" role="group" aria-label="Items to check">
        {subjects.map(item => (
          <label key={item.id}>
            <input type="checkbox" name="code-target" value={item.id} checked={targets.includes(item.id)}
              disabled={targets.length >= 10 && !targets.includes(item.id)} onChange={() => toggle(item.id)} />
            <span>{item.label} · {item.id}</span>
          </label>
        ))}
      </div>
      {targets.length > 0 && <>
        <p>Review the names, settings and notes for secrets before copying. Your clipboard may sync across devices.</p>
        <label>Prompt for your agent
          <textarea name="code-prompt" className="text-input" readOnly rows={4} value={prompt} onFocus={event => event.target.select()} />
        </label>
        <button type="button" className="button" onClick={async () => {
          if (!eligible() || useDiagram.getState().model !== base.model || useDiagrams.getState().id !== base.id) return
          if (await copyText(prompt)) setCopied(true)
          else useUi.getState().toast('info', 'Select the prompt and copy it manually.')
        }}>{copied ? 'Copied' : 'Copy prompt'} · {targets.length} selected</button>
        <label>Paste the agent’s JSON reply
          <textarea name="code-reply" className="text-input" rows={3} autoComplete="off" spellCheck={false} value={reply} onChange={event => setReply(event.target.value)} />
        </label>
        {reply && <CodeFindings text={reply} check={{ request, targets }} />}
      </>}
    </div>
  )
}
