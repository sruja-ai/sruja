import type { LiveControlMessage } from '../io/liveSession.ts'
import type { Turn } from './stream.ts'

const answers = {
  declined: 'Request declined.',
  expired: 'Request expired.',
  pending: 'Request pending',
  unavailable: 'Request unavailable. Try again later.',
}

export function HandOff({ turn, owner, send }: { turn: Turn; owner: boolean; send(action: LiveControlMessage): void }) {
  const { control, request, requests, busy, notice } = turn
  if (!control) return null
  const holder = control.holder === 'owner' ? 'Owner' : control.label ?? 'Guest'
  return <div className="live-turn">
    <span role="status">{control.you ? 'You have control' : holder + ' has control'}{control.you && busy && ' · Syncing…'}</span>
    {notice && <span role="status">{notice}</span>}
    {owner ? <>
      {!control.you && <span>Take back control before ending the session.</span>}
      {!control.you && <button className="button button--primary" onClick={() => send({ type: 'take' })}>Take back control</button>}
      {requests.map(({ id, label }) => <div key={id} className="live-turn">
        <span>{label} requests control</span>
        <button className="button button--primary" disabled={!control.you || busy} onClick={() => send({ type: 'grant', id })}>Allow</button>
        <button className="button" onClick={() => send({ type: 'decline', id })}>Decline</button>
      </div>)}
    </> : control.you ?
      <button className="button" disabled={busy} onClick={() => send({ type: 'release' })}>Release control</button> :
      <>
        {request && <span role="status">{answers[request.state]} {request.label}</span>}
        {request?.state !== 'pending' && <button className="button" onClick={() => send({ type: 'request' })}>Request control</button>}
      </>}
  </div>
}
