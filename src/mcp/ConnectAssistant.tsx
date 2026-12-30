import { useState } from 'react'
import { TemporaryAccess } from './TemporaryAccess.tsx'
import { shareServiceAddress } from '../io/shareRequest.ts'
import { assistants, mcpEndpoint, stepsFor, type Assistant, type Step } from './setup.ts'

function Snippet({ step }: { step: Step }) {
  const [status, setStatus] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(step.value)
      setStatus('Copied')
    } catch {
      setStatus('Select the text below and copy it manually.')
    }
  }
  return <div className="mcp-snippet">
    <div><strong>{step.title}</strong>
      <button type="button" className="button" aria-label={'Copy · ' + step.title} onClick={() => void copy()}>Copy</button>
    </div>
    <span role="status">{status}</span>
    <code dir="ltr">{step.value}</code>
    {step.hint && <p>{step.hint}</p>}
  </div>
}

export function ConnectAssistant() {
  const hosted = mcpEndpoint(shareServiceAddress())
  const [assistant, setAssistant] = useState<Assistant>('Codex')
  const [mode, setMode] = useState(hosted ? 'hosted' : 'local')
  const [address, setAddress] = useState('')
  const local = mode === 'local'
  const endpoint = mode === 'hosted' ? hosted : mcpEndpoint(address)
  const steps = local ? stepsFor(assistant) : endpoint ? stepsFor(assistant, endpoint) : []
  const webLocal = local && assistant === 'Claude on the web'
  return <>
    <h1>Connect your AI assistant</h1>
    <p>Use MCP to share architecture context and draft diagrams for review.</p>
    <div className="mcp-choices">
      <label>Assistant
        <select id="mcp-assistant" value={assistant} onChange={event => setAssistant(event.target.value as Assistant)}>
          {assistants.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>Connection
        <select id="mcp-mode" value={mode} onChange={event => setMode(event.target.value)}>
          <option value="hosted" disabled={!hosted}>Hosted{!hosted && ' · unavailable'}</option>
          <option value="local">Local project</option>
          <option value="self">Self-hosted</option>
        </select>
      </label>
    </div>
    {mode === 'self' && <>
      <label>Organization’s MCP address
        <input type="url" dir="ltr" id="mcp-address" placeholder="https://share.example.org/mcp" value={address}
          autoComplete="off" spellCheck={false} onChange={event => setAddress(event.target.value)} />
      </label>
      {address && !endpoint && <p role="alert">Enter an HTTPS address with no credentials, query or fragment. Only the /mcp path is supported.</p>}
      <p>Ask your administrator for a trusted Sruja endpoint. This page only generates setup instructions.</p>
    </>}
    {webLocal ? <p role="status">Claude on the web requires a reachable remote server. Choose a hosted connection or switch to Claude Code to work locally.</p>
      : local ? <>
        <p>Install @sruja/cli on your PATH. Replace /path/to/project with the absolute project folder before using these examples. Sruja reads diagrams under architecture/. Your assistant may send tool results to its provider.</p>
        <Snippet step={{ title: 'Install once with npm', value: 'npm install --global --ignore-scripts @sruja/cli' }} />
      </> : <p>No Sruja install needed. Your selected context and hosted drafts are processed by the server, even with a local model.</p>}
    {steps.length > 0 && <section key={assistant + mode + endpoint}>
      {!local && (assistant === 'Claude Code' || assistant === 'Codex') && <>
        <p>Have your browser ready before starting login. For an account-free draft, choose <strong>Verify with Cloudflare</strong> and then <strong>Start a temporary session</strong>. Keep using the same browser profile.</p>
        {mode === 'hosted' && <TemporaryAccess approval={null} />}
      </>}
      {steps.map(step => <Snippet key={step.title} step={step} />)}
      {!local && (assistant === 'Claude Code' || assistant === 'Codex') && <details>
        <summary>Login timed out or localhost refused the connection?</summary>
        <p>Close the old approval tab. Run <strong>{assistant === 'Claude Code' ? 'claude' : 'codex'} mcp login sruja</strong> again and approve only the newest request. Use your configured name if you renamed Sruja.</p>
        <p>Your tool listens on localhost briefly. You do not need to start a server or share the callback URL.</p>
      </details>}
      {!local && assistant !== 'Claude Code' && assistant !== 'Codex' && <p>Review the browser request before granting access. Client OAuth support varies. If sign-in is unavailable, try a local project with a desktop client.</p>}
      <Snippet step={{ title: 'Try asking your assistant', value: local
        ? 'Use Sruja to list the architecture diagrams in this project. Summarize one dependency and cite its source.'
        : 'List the Sruja tools I authorized. If drafting is available, sketch a checkout service sending receipt jobs to a queue and return a review link.' }} />
    </section>}
    <p><a href="?mcp=1">Manage connections</a> · <a href="?mcp=1&sample=1#try">Try a sample</a></p>
  </>
}
