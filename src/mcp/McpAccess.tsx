import { ConnectAssistant } from './ConnectAssistant.tsx'
import { Decisions, LinkOptions, ReaderAccess, RelatedDiagrams } from './DiagramAccess.tsx'
import { WorkspacePolicy } from './WorkspacePolicy.tsx'
import { TemporaryAccess } from './TemporaryAccess.tsx'
import { PrivateDraft, TemporaryDraft, SampleDraft, type OpenDraft } from './DraftPreview.tsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { firebaseAuth, ownerOf, type AuthApi, type SignedIn } from '../io/firebaseAuth.ts'
import { sharingOn } from '../io/shareRequest.ts'
import { SignInButtons } from '../panels/SignInButtons.tsx'
import { ConnectionMark, ConsentIntro } from './ConsentIntro.tsx'
import { OptionRow } from './OptionRow.tsx'
import { approvalFor, requestsFor, restrictsDrafts, returnsTo, SignInNeeded, type Approval, type Choices, type DiagramSelection, type Snapshot } from './request.ts'
import { reviewLinkIn } from './reviewLink.ts'
import './access.css'

// Clients choose their own listener timeout. A long pause is a reason to
// recheck the terminal, never proof of expiry or permission to reconnect.
function LocalRequest({ children, busy, onPause }: { children: ReactNode; busy: boolean; onPause: () => void }) {
  const [checked, setChecked] = useState(Date.now)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    const check = () => {
      if (Date.now() - checked >= 90_000) setPaused(true)
    }
    const timer = window.setTimeout(() => setPaused(true), 90_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [checked])
  const waiting = paused && !busy
  useLayoutEffect(() => { if (waiting) onPause() }, [waiting, onPause])
  return <>
    {waiting ? <section role="alert">
      <h2>Is your tool still waiting for this request?</h2>
      <p>If login timed out or localhost refused the connection, close this tab. Restart login in your tool and use only the newest request.</p>
      <p>Claude Code</p><code>claude mcp login sruja</code>
      <p>Codex</p><code>codex mcp login sruja</code>
      <p>Use the server name you configured. No local server or launcher is needed.</p>
      <button className="button" onClick={() => { setChecked(Date.now()); setPaused(false) }}>My tool is still waiting</button>
    </section> : <p>Keep your tool open and finish in this tab while it waits. If it stopped waiting, restart login and use the new tab.</p>}
    <div hidden={waiting}>{children}</div>
  </>
}

type AccountProps = { user: SignedIn; auth: AuthApi; approval: Approval | null; deny: () => void; lock: (busy: boolean) => void }

function Account({ user, auth, approval, deny, lock }: AccountProps) {
  const [api, setApi] = useState<ReturnType<typeof requestsFor>>()
  const [choices, setChoices] = useState<Choices>()
  const scopes = new URLSearchParams(approval?.request).get('scope')?.split(' ')
  const [drafts, setDrafts] = useState(false)
  const [link, setLink] = useState('')
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [diagram, setDiagram] = useState('')
  const [decisionKeys, setDecisionKeys] = useState<string[]>([])
  const [related, setRelated] = useState<DiagramSelection[]>([])
  const [adding, setAdding] = useState(false)
  const restricted = restrictsDrafts(snapshot, related)
  const count = related.reduce((sum, item) => sum + item.decisionKeys.length, decisionKeys.length)
  const resetSelection = (id = '') => {
    setDiagram(id)
    setDecisionKeys([])
    setRelated([])
    setAdding(false)
  }
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [disconnected, setDisconnected] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [policyRefresh, setPolicyRefresh] = useState(0)

  useEffect(() => {
    const session = new AbortController()
    const current = requestsFor(auth, user, session.signal)
    void current.choices().then(result => {
      if (session.signal.aborted) return
      setSnapshot(undefined)
      resetSelection()
      setLink('')
      setApi(current)
      setChoices(result)
    }, error => {
      if (!session.signal.aborted) setProblem(error instanceof SignInNeeded
        ? 'Your session expired. Sign out and sign in again.'
        : 'Could not check access. Check your connection and try again.')
    })
    return () => session.abort()
  }, [auth, user])

  useEffect(() => {
    if (!api || !link || !choices) return
    let current = true
    void api.diagrams(link).then(result => {
      if (current) {
        if (!!result.delegated !== !!choices.links.find(item => item.id === link)?.delegated) {
          setProblem('Your access changed. Start a new request from your tool.')
          return
        }
        // A link with one diagram leaves nothing more to choose.
        resetSelection(result.diagrams.length === 1 ? result.diagrams[0]!.id : '')
        setSnapshot(result)
      }
    }, () => {
      if (current) setProblem('Could not load this published version. Start a new request from your tool.')
    })
    return () => { current = false }
  }, [api, link, choices])

  const allow = async () => {
    if (!api || !approval || adding || (drafts && restricted) || (link ? !snapshot || snapshot.link !== link || !diagram : !drafts) || busy) return
    setBusy(true)
    lock(true)
    setSubmitted(true)
    try {
      const redirect = await api.approve(approval, snapshot, diagram, drafts, decisionKeys, related)
      if (ownerOf(auth.current()) === ownerOf(user)) window.location.replace(redirect)
    } catch {
      setBusy(false)
      lock(false)
      setProblem('Could not complete the connection. Check your access before starting a new request.')
    }
  }

  const disconnect = async () => {
    if (!api || busy) return
    setProblem('')
    setBusy(true)
    try {
      await api.revoke()
      setDisconnected(true)
    } catch {
      setProblem('Could not confirm disconnection. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    setSigningOut(true)
    try {
      await auth.signOut()
    } catch {
      setProblem('Could not sign out. Check your connection and try again.')
    } finally {
      setSigningOut(false)
    }
  }

  const reloadChoices = () => {
    if (!api) return
    void api.choices().then(result => {
      setSnapshot(undefined)
      resetSelection()
      setLink('')
      setProblem('')
      setChoices(result)
      setPolicyRefresh(value => value + 1)
    }, error => {
      if (error instanceof Error && error.name === 'AbortError') return
      setProblem(error instanceof SignInNeeded
        ? 'Your session expired. Sign out and sign in again.'
        : 'Could not refresh access status. Reload the page to check.')
    })
  }

  const selected = snapshot?.diagrams.find(item => item.id === diagram)
  return (
    <section>
      <p>Signed in as <strong><bdi>{user.email ?? user.uid}</bdi></strong>{' '}
        <button type="button" className="link-button" disabled={busy || signingOut} onClick={() => void signOut()}>Sign out</button>
      </p>
      {!problem && !choices && <p role="status">Checking access…</p>}
      {problem && <p role="alert">{problem} <a href="?mcp=1">Manage access</a></p>}
      {!approval && choices && (
        choices.active && !disconnected ? (
          <>
            <p>A tool is connected. Disconnect to stop future requests. Private drafts expire after 24 hours. Team access or version changes may end access earlier.</p>
            <button type="button" className="button button--danger" disabled={busy || signingOut} onClick={() => void disconnect()}>
              {busy ? 'Disconnecting…' : 'Disconnect tool'}
            </button>
          </>
        ) : <p role="status">{disconnected ? 'Tool disconnected.' : 'No tool has access.'}</p>
      )}
      {choices?.teamAccess === 'off' && <p>Your Workspace disables team diagrams for AI tools. You can still create private drafts or connect eligible personal diagrams.</p>}
      {choices?.teamAccess === 'owners' && <p>Your Workspace allows only owners to connect team diagrams.</p>}
      {choices?.teamAccess === 'readers' && <p>Your Workspace lets authorized readers connect diagrams listed in its directory. Each reader chooses what to share with a tool.</p>}
      {!approval && choices?.teamAccess && api && <WorkspacePolicy api={api} disabled={busy || signingOut} onSaved={reloadChoices} />}
      {!approval && choices && api && (!choices.teamAccess || choices.teamAccess === 'delegated') && <ReaderAccess key={policyRefresh} api={api} links={choices.links} disabled={busy || signingOut} />}
      {approval && choices && api && !problem && (
        <>
          {(!scopes || scopes.includes('diagram:read')) && (choices.links.length === 0 ? (
            <p>No published diagrams are available for reading.</p>
          ) : (
            <>
              <label>Published link
                <select id="mcp-link" disabled={busy || signingOut} value={link} onChange={event => {
                  setSnapshot(undefined)
                  resetSelection()
                  setLink(event.target.value)
                }}>
                  <option value="">No diagram access</option>
                  <LinkOptions links={choices.links} />
                </select>
              </label>
              {link && !snapshot && <p role="status">Loading diagrams…</p>}
              {snapshot && (
                <>
                  {snapshot.diagrams.length > 1 && <label>Diagram to share, version {snapshot.version}
                    <select id="mcp-diagram" disabled={busy || signingOut} value={diagram} onChange={event => resetSelection(event.target.value)}>
                      <option value="">Choose one diagram</option>
                      {snapshot.diagrams.map(item => <option key={item.id} value={item.id}>{item.name} (#{Number(item.id) + 1})</option>)}
                    </select>
                  </label>}
                  {selected && <p role="status"><strong><bdi>{selected.name}</bdi></strong> · {selected.blocks} blocks · {selected.connections} connections</p>}
                  {selected && snapshot.proposalsAllowed === false && <p>Team policy · Read only</p>}
                  {selected && <details className="mcp-terms" onToggle={event => { if (!event.currentTarget.open) setAdding(false) }}>
                    <summary>More options</summary>
                    <Decisions selection={{ snapshot, diagram, decisionKeys }} count={count} disabled={busy || signingOut} change={setDecisionKeys} />
                    <RelatedDiagrams access={{ api, links: choices.links, disabled: busy || signingOut }}
                      primary={{ snapshot, diagram, decisionKeys }} related={related} count={count} change={setRelated} adding={adding} toggle={setAdding} />
                  </details>}
                </>
              )}
            </>
          ))}
        </>
      )}
      {approval && choices && !problem && (!scopes || scopes.includes('draft:create')) && <>
        <OptionRow id="allow-drafts" title="Create private drafts" checked={drafts} disabled={busy || signingOut || (restricted && !drafts)} onChange={event => setDrafts(event.target.checked)}>
          The tool can draw something new{(!scopes || scopes.includes('diagram:read')) && ' or suggest changes to the diagram you share'}. Only your account can open its drafts.
        </OptionRow>
        {drafts && !link && (!scopes || scopes.includes('diagram:read')) && <p role="status">No diagram is selected. The tool can create new drafts but cannot read an existing diagram or propose changes to it.</p>}
      </>}
      {approval && restricted && (!scopes || scopes.includes('draft:create')) && <p role="alert">
        Team policy allows reading only for at least one selected diagram. {drafts
          ? 'Uncheck Create private drafts or remove the restricted diagrams to continue.'
          : 'Remove the restricted diagrams to enable drafts.'}
      </p>}
      {approval && choices && !problem && <p className="mcp-hint">Approval replaces any previous MCP connection for this account.</p>}
      {approval && !(submitted && problem) && <div className="mcp-actions">
        <button type="button" className="button" disabled={busy || signingOut} onClick={deny}>Deny</button>
        {!problem && <button type="button" className="button button--primary" disabled={busy || signingOut || adding || (drafts && restricted) || (link ? !selected : !drafts)} onClick={() => void allow()}>
          {busy ? 'Connecting…' : drafts ? selected ? 'Allow reading and drafts' : 'Allow drafts only' : 'Allow read access'}
          {!busy && related.length > 0 && ' · ' + (related.length + 1) + ' diagrams'}
          {!busy && count > 0 && ' · ' + count + (count === 1 ? ' decision' : ' decisions')}
        </button>}
      </div>}
    </section>
  )
}

function Session({ user, auth, approval, deny, lock }: Omit<AccountProps, 'user'> & { user: SignedIn | null }) {
  const scopes = approval && new URLSearchParams(approval.request).get('scope')?.split(' ')
  const read = !scopes || scopes.includes('diagram:read')
  const create = !scopes || scopes.includes('draft:create')
  if (user) return <Account key={ownerOf(user)} user={user} auth={auth} approval={approval} deny={deny} lock={lock} />
  return (
    <section>
      {approval && <h2>{read ? 'Use your own diagrams' : 'Use your account'}</h2>}
      {approval ? <p>Sign in to {[read && 'choose a published diagram', create && 'keep drafts longer'].filter(Boolean).join(' or ')}.</p> : <p>Sign in for private drafts or access to existing diagrams.</p>}
      <SignInButtons />
      {approval && <div className="mcp-actions"><button type="button" className="button" onClick={deny}>Deny</button></div>}
    </section>
  )
}

/** The two ways to approve a request. Signed-in people see their own diagrams before the samples. */
function Controls({ approval, deny }: Pick<AccountProps, 'approval' | 'deny'>) {
  const [temporaryBusy, setTemporaryBusy] = useState(false)
  const [accountBusy, setAccountBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  // A person check left running behind the pause notice would connect without asking, so a pause restarts the samples.
  const [pauses, setPauses] = useState(0)
  const restartSamples = useCallback(() => setPauses(count => count + 1), [])
  const auth = firebaseAuth()
  const [user, setUser] = useState(() => auth.current())
  useEffect(() => auth.available ? auth.whenChanged(setUser) : undefined, [auth])
  const samples = !accountBusy && <TemporaryAccess key={'samples ' + pauses + (user ? ownerOf(user) : '') + (approval?.request ?? '')} approval={approval} lock={setTemporaryBusy} onChecking={setChecking} secondary={!!user} />
  const account = !temporaryBusy && auth.available && <div key="account" hidden={checking}><Session user={user} auth={auth} approval={approval} deny={deny} lock={setAccountBusy} /></div>
  const controls = <>
    {user ? [account, samples] : [samples, account]}
    {!temporaryBusy && (checking || !auth.available) && approval && <button className="button" onClick={deny}>Deny</button>}
  </>
  return approval?.callback.startsWith('http://') ? <LocalRequest busy={accountBusy || temporaryBusy} onPause={restartSamples}>{controls}</LocalRequest> : controls
}

export function McpAccess({ request, open }: { request: string | null; open: OpenDraft }) {
  const [denied, setDenied] = useState(false)
  // A connection request can carry extra parameters, so it is recognized before a review link.
  const approval = useMemo(() => request ? approvalFor(request) : null, [request])
  const review = approval ? null : reviewLinkIn(request ?? '')
  const damaged = review === 'damaged'
  const temporary = !damaged && review?.kind === 'temporary' ? review.id : undefined
  const id = !damaged && review?.kind === 'draft' ? review.id : undefined
  if (request === 'setup' || request === 'try' || (temporary && sharingOn()) || (id && sharingOn() && firebaseAuth().available)) {
    return <main className="mcp-page"><article>
      <div className="mcp-brand"><img src={import.meta.env.BASE_URL + 'favicon.svg'} width="24" height="24" alt="" /> Sruja</div>
      {request === 'setup' ? <ConnectAssistant /> : temporary ? <TemporaryDraft id={temporary} open={open} /> : id ? <PrivateDraft id={id} open={open} /> : <SampleDraft open={open} />}
    </article></main>
  }
  const invalid = request !== '' && !approval && !review
  // A sound review link that reaches here could not open because sharing or sign-in is off.
  const enabled = !invalid && !review && sharingOn()
  return (
    <main className="mcp-page">
      <article>
        {approval && !denied ? <ConnectionMark approval={approval} />
          : <div className="mcp-brand"><img src={import.meta.env.BASE_URL + 'favicon.svg'} width="24" height="24" alt="" /> Sruja</div>}
        <h1>{denied ? 'Request denied' : damaged ? 'Review link incomplete' : approval ? 'Connect ' + (returnsTo(approval) ?? 'a tool') + ' to Sruja?' : 'MCP connections'}</h1>
        {request === '' && <p><a href="?mcp=1&connect=1#setup">Connect your AI assistant</a></p>}
        {request === '' && <p><a href="?mcp=1&temporary=1#try">Try a sample without signing in</a></p>}
        {denied ? <p>You can close this tab. No new access was granted.</p>
          : damaged ? <p role="alert">This review link is incomplete or was changed. Ask your assistant to repeat the exact link, then open it in this browser.</p>
          : invalid ? <p role="alert">This request is invalid or embedded in another page. Start again from your tool.</p>
          : !enabled ? <p role="alert">Remote connections are unavailable in this build of Sruja.</p>
          : <>
              {approval && <ConsentIntro approval={approval} />}
              <Controls approval={approval} deny={() => setDenied(true)} />
            </>}
      </article>
    </main>
  )
}
