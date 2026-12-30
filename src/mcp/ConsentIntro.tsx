import { Check, MessageCircle, Terminal, X } from 'lucide-react'
import { returnsTo, type Approval } from './request.ts'

/** The two ends of the connection, named by where the approval goes. */
export function ConnectionMark({ approval }: { approval: Approval }) {
  const app = returnsTo(approval)
  const Icon = app ? MessageCircle : Terminal
  return <div className="mcp-connection">
    <span className="mcp-connection__end"><span className="mcp-connection__tile"><Icon size={18} aria-hidden="true" /></span>{app ?? 'Your tool'}</span>
    <span className="mcp-connection__line" aria-hidden="true" />
    <span className="mcp-connection__end"><span className="mcp-connection__tile"><img src={import.meta.env.BASE_URL + 'favicon.svg'} width="24" height="24" alt="" /></span>Sruja</span>
  </div>
}

/** Who is asking, where approval leads and what it can and cannot allow. The full terms stay one press away. */
export function ConsentIntro({ approval }: { approval: Approval }) {
  const app = returnsTo(approval)
  const scopes = new URLSearchParams(approval.request).get('scope')?.split(' ')
  const can = [
    ...(!scopes || scopes.includes('diagram:read') ? ['Read the diagrams and decisions you choose'] : []),
    ...(!scopes || scopes.includes('draft:create') ? ['Create private drafts for you to review'] : []),
  ]
  const cannot = ['Edit, publish or approve your diagrams', 'See notes, block properties or diagrams you don’t choose']
  return <>
    <p>Only continue if you started this request{app && ' in ' + app}. Sruja can’t verify which tool asked. If you approve, your browser will return to this address.</p>
    <code dir="ltr">{approval.callback}</code>
    <div className="mcp-summary">
      <div>
        <h2>If you allow it, {app ?? 'the tool'} can</h2>
        <ul>{can.map(text => <li key={text}><Check className="mcp-summary__can" size={16} aria-hidden="true" />{text}</li>)}</ul>
      </div>
      <div>
        <h2>It can’t</h2>
        <ul>{cannot.map(text => <li key={text}><X size={16} aria-hidden="true" />{text}</li>)}</ul>
      </div>
    </div>
    <p>Access lasts up to one hour. The tool may keep data it has already read.</p>
    <details className="mcp-terms">
      <summary>See exactly what is shared</summary>
      <p>The Sruja service can read published team diagrams. You choose a primary diagram and any related diagrams. For each, the tool receives its name, each block’s ID, name and type, and each connection’s ID, source ID, destination ID and label. Where policy permits, you can also share individual accepted decisions.</p>
      <p>The tool receives no notes, block properties, unselected diagrams, encrypted copies or local edits. The tool cannot edit your diagram.</p>
      <p>Access is not renewed. It ends sooner if you publish a new version, transfer ownership, change sharing permissions, stop sharing or disconnect.</p>
      {(!scopes || scopes.includes('draft:create')) && <p>The tool can propose edits only to the primary diagram. If you sign in, your proposals stay private to your account, which is required to open the preview. Sruja keeps each draft for up to 24 hours of access. The Sruja service can read the draft. The tool cannot publish or approve it.</p>}
    </details>
  </>
}
