import { Check, Clock, MessageCircle, Terminal, X } from 'lucide-react'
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

/** What approval allows, in a few lines. The full terms and the exact return address stay one press away. */
export function ConsentIntro({ approval }: { approval: Approval }) {
  const app = returnsTo(approval)
  const scopes = new URLSearchParams(approval.request).get('scope')?.split(' ')
  const read = !scopes || scopes.includes('diagram:read')
  const create = !scopes || scopes.includes('draft:create')
  const address = <code dir="ltr">{approval.callback}</code>
  return <>
    <p>Only continue if you started this request{app && ' in ' + app}.</p>
    {!app && <>
      <p>Sruja can’t verify which tool asked. If you approve, your browser will return to this address.</p>
      {address}
    </>}
    <ul className="mcp-summary">
      {read && <li><Check size={16} aria-hidden="true" />Reads only what you choose</li>}
      {create && <li><Check size={16} aria-hidden="true" />Creates private drafts, if you allow it</li>}
      <li><X size={16} aria-hidden="true" />Can’t edit or publish your diagrams</li>
      <li><Clock size={16} aria-hidden="true" />Access ends within an hour. The tool may keep what it has read.</li>
    </ul>
    <details className="mcp-terms">
      <summary>What is shared, exactly</summary>
      {app && <>
        <p>Sruja can’t verify which tool asked. If you approve, your browser will return to this address.</p>
        {address}
      </>}
      {read && <p>The Sruja service can read published team diagrams. You choose a primary diagram and any related diagrams. For each, the tool receives its name, each block’s ID, name and type, and each connection’s ID, source ID, destination ID and label. Where policy permits, you can also share individual accepted decisions.</p>}
      {read && <p>With samples, the tool can read and search Checkout (Orders writes to Store) and Shipping (Dispatch writes to Shipments). Checkout is primary{create && ', so suggested changes go to a copy of it'}.</p>}
      <p>The tool receives no notes, block properties, unselected diagrams, encrypted copies or local edits. The tool cannot edit your diagram.</p>
      <p>Access is not renewed. It lasts up to one hour, or 15 minutes with samples. It ends sooner if you publish a new version, transfer ownership, change sharing permissions, stop sharing or disconnect.</p>
      {create && <>
        {read && <p>The tool can propose edits only to the primary diagram you choose.</p>}
        <p>Drafts made through your account stay private to it, and it is required to open the preview. Sruja keeps each one for up to 24 hours of access. Drafts from a sample session open only in this browser profile and end with the session.</p>
        <p>The Sruja service can read drafts. The tool cannot publish or approve them.</p>
      </>}
    </details>
  </>
}
