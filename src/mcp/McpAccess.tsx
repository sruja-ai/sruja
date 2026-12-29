import { useEffect, useState } from 'react'
import { firebaseAuth, ownerOf, type AuthApi, type SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'
import { SignInButtons } from '../panels/SignInButtons.tsx'
import { approvalFor, requestsFor, SignInNeeded, type Approval, type Choices, type Snapshot } from './request.ts'
import './access.css'

function Setup() {
  const endpoint = shareServiceAddress() + '/mcp'
  return (
    <section>
      <h2>Connect a tool</h2>
      <p>Use this remote MCP address in a tool you trust.</p>
      <code>{endpoint}</code>
      <h3>Codex</h3>
      <code>{`codex mcp add sruja --url ${endpoint}\ncodex mcp login sruja`}</code>
      <h3>Claude Code</h3>
      <code>{`claude mcp add --transport http sruja ${endpoint}`}</code>
      <p>Then run <kbd>/mcp</kbd> in Claude Code and choose Sruja to sign in.</p>
    </section>
  )
}

function Scope({ approval }: { approval: Approval }) {
  return (
    <>
      <p>Only continue if you started this request. Sruja can’t verify which tool asked. If you approve, your browser will return to this address.</p>
      <code dir="ltr">{approval.callback}</code>
      <h2>What the tool can read</h2>
      <p>The tool can read one published snapshot. It includes the diagram name, each block’s ID, name and type, and each connection’s ID, source ID, destination ID and label.</p>
      <p>Notes, block properties, other diagrams and local edits stay private. The tool cannot edit your diagram.</p>
      <p>Access lasts up to one hour without renewal. It ends sooner if you publish a new version, transfer ownership, change sharing permissions, stop sharing or disconnect. The tool may keep data it has already read.</p>
    </>
  )
}

type AccountProps = { user: SignedIn; auth: AuthApi; approval: Approval | null; deny: () => void }

function Account({ user, auth, approval, deny }: AccountProps) {
  const [api, setApi] = useState<ReturnType<typeof requestsFor>>()
  const [choices, setChoices] = useState<Choices>()
  const [link, setLink] = useState('')
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [diagram, setDiagram] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [disconnected, setDisconnected] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    const session = new AbortController()
    const current = requestsFor(auth, user, session.signal)
    void current.choices().then(result => {
      if (session.signal.aborted) return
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
    if (!api || !link) return
    let current = true
    void api.diagrams(link).then(result => {
      if (current) setSnapshot(result)
    }, () => {
      if (current) setProblem('Could not load this published version. Start a new request from your tool.')
    })
    return () => { current = false }
  }, [api, link])

  const allow = async () => {
    if (!api || !approval || !snapshot || snapshot.link !== link || !diagram || busy) return
    setBusy(true)
    setSubmitted(true)
    try {
      const redirect = await api.approve(approval, snapshot, diagram)
      if (ownerOf(auth.current()) === ownerOf(user)) window.location.replace(redirect)
    } catch {
      setBusy(false)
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
            <p>A tool has read access to one published diagram. Disconnect to stop future reads.</p>
            <button type="button" className="button button--danger" disabled={busy || signingOut} onClick={() => void disconnect()}>
              {busy ? 'Disconnecting…' : 'Disconnect tool'}
            </button>
          </>
        ) : <p role="status">{disconnected ? 'Tool disconnected.' : 'No tool has access.'}</p>
      )}
      {approval && choices && !problem && (
        <>
          {choices.links.length === 0 ? (
            <p>There are no eligible links. Publish a team link you own in Sruja, then restart the connection.</p>
          ) : (
            <>
              <label>Team link you own
                <select id="mcp-link" disabled={busy || signingOut} value={link} onChange={event => {
                  setSnapshot(undefined)
                  setDiagram('')
                  setLink(event.target.value)
                }}>
                  <option value="">Choose a published link</option>
                  {choices.links.map(item => <option key={item.id} value={item.id}>{item.title} ({item.id})</option>)}
                </select>
              </label>
              {link && !snapshot && <p role="status">Loading diagrams…</p>}
              {snapshot && (
                <>
                  <label>Diagram in version {snapshot.version}
                    <select id="mcp-diagram" disabled={busy || signingOut} value={diagram} onChange={event => setDiagram(event.target.value)}>
                      <option value="">Choose one diagram</option>
                      {snapshot.diagrams.map(item => <option key={item.id} value={item.id}>{item.name} (#{Number(item.id) + 1})</option>)}
                    </select>
                  </label>
                  {selected && <p role="status"><strong><bdi>{selected.name}</bdi></strong> · {selected.blocks} blocks · {selected.connections} connections</p>}
                </>
              )}
              <p>Approval replaces any previous MCP connection for this account.</p>
            </>
          )}
        </>
      )}
      {approval && !(submitted && problem) && <div className="mcp-actions">
        <button type="button" className="button" disabled={busy || signingOut} onClick={deny}>Deny</button>
        {!problem && <button type="button" className="button button--primary" disabled={busy || signingOut || !selected} onClick={() => void allow()}>
          {busy ? 'Connecting…' : 'Allow read access'}
        </button>}
      </div>}
    </section>
  )
}

function Session({ approval, deny }: Pick<AccountProps, 'approval' | 'deny'>) {
  const auth = firebaseAuth()
  const [user, setUser] = useState(() => auth.current())
  useEffect(() => auth.whenChanged(setUser), [auth])
  if (user) return <Account key={ownerOf(user)} user={user} auth={auth} approval={approval} deny={deny} />
  return (
    <section>
      <p>Sign in with the Sruja account that owns the team link.</p>
      <SignInButtons />
      {approval && <button type="button" className="button" onClick={deny}>Deny</button>}
    </section>
  )
}

export function McpAccess({ request }: { request: string | null }) {
  const [denied, setDenied] = useState(false)
  const approval = request ? approvalFor(request) : null
  const invalid = request !== '' && !approval
  const enabled = !invalid && sharingOn() && firebaseAuth().available
  return (
    <main className="mcp-page">
      <article>
        <div className="mcp-brand"><img src={import.meta.env.BASE_URL + 'favicon.svg'} width="24" height="24" alt="" /> Sruja</div>
        <h1>{denied ? 'Request denied' : approval ? 'Share one diagram with a tool?' : 'MCP connections'}</h1>
        {denied ? <p>You can close this tab. No new access was granted.</p>
          : invalid ? <p role="alert">This request is invalid or embedded in another page. Start again from your tool.</p>
          : !enabled ? <p role="alert">Remote connections are unavailable in this build of Sruja.</p>
          : <>
              {approval && <Scope approval={approval} />}
              <Session approval={approval} deny={() => setDenied(true)} />
              {!approval && <Setup />}
            </>}
      </article>
    </main>
  )
}
