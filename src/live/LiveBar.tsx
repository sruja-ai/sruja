import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Radio } from 'lucide-react'
import { firebaseAuth, canUseTeamLinks, ownerOf } from '../io/firebaseAuth.ts'
import { askShareService, fetchTeamVersion, isLinkMadeAt } from '../io/share.ts'
import { pageStorage } from '../io/storage.ts'
import { sharePath } from '../io/shareProtocol.ts'
import { askShareServiceFor, sharingOn, WAIT_ASK } from '../io/shareRequest.ts'
import { fetchLinkAccess } from '../io/teamAccess.ts'
import type { LiveStatus, ViewerList } from '../io/liveSession.ts'
import type { Model } from '../model/types.ts'
import { signedInAs, useAccount } from '../state/account.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { hasPublishBase } from '../state/publishOffer.ts'
import { bindOriginTo, originMadeAtOf, originOf, originTrustedHere, type Origin } from '../state/teamLinks.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from '../panels/Dialog.tsx'
import { Viewers } from './Viewers.tsx'
import { LiveView } from './LiveView.tsx'
import { HandOff } from './HandOff.tsx'
import { retain, summary } from './retain.ts'
import { stream, type Phase, type Turn } from './stream.ts'
import './live.css'

// Remember only the privacy choice on this browser. No account or link identifier is stored.
const HIDE_NAME = 'sruja:live:hide-name'
function shareNameHere() {
  try { return pageStorage().getItem(HIDE_NAME) !== '1' }
  catch { return false }
}

type Offer = { madeAt: string; owner: boolean; workspace: boolean; session?: string }
type Scope = { id: string; account: string; origin: Origin }

const words: Record<Phase, string> = {
  connecting: 'Connecting…', live: 'Live', reconnecting: 'Reconnecting…',
  ended: 'Live session ended.', denied: 'Access lost. Check your account or ask the link owner.',
  unavailable: 'Live connection lost. Try again from the team link.',
  taken: 'Another window is sharing this diagram.', large: 'The live drawing is too large. Reduce it and try again.',
}

function current({ id, account, origin }: Scope) {
  return useDiagrams.getState().id === id && ownerOf(firebaseAuth().current()) === account && originOf(id)?.share === origin.share
}

async function offerFor(scope: Scope): Promise<Offer | null> {
  const { id, origin: { share, version } } = scope
  const token = await firebaseAuth().idToken()
  if (!token || !current(scope)) return null
  let madeAt = originMadeAtOf(id)
  if (!madeAt) {
    if (!originTrustedHere(id)) return null
    const published = await fetchTeamVersion(share, version, token)
    if (!published.ok || !published.value.linkMadeAt || !isLinkMadeAt(published.value.linkMadeAt) || !current(scope)) return null
    madeAt = published.value.linkMadeAt
    bindOriginTo(id, madeAt)
  }
  const response = await askShareServiceFor(sharePath(share) + '/live', { method: 'GET', headers: { Authorization: 'Bearer ' + token } }, WAIT_ASK)
  if (typeof response === 'string' || !response.ok) return null
  const { live } = await response.json() as LiveStatus
  if (live && typeof live.session === 'string' && live.session) return { madeAt, owner: false, workspace: false, session: live.session }
  if (live !== null) return null
  const access = await fetchLinkAccess(share, token)
  if (!access.ok || access.value.part !== 'owner' || !access.value.owned) return null
  return { madeAt, owner: true, workspace: access.value.owned.audience === 'workspace' }
}

export function LiveBar({ id }: { id: string }) {
  const { account } = useAccount()
  const who = signedInAs(account)
  const key = ownerOf(who)
  const origin = originOf(id)
  if (!origin || !key || !canUseTeamLinks(who) || !sharingOn()) return null
  return <Session key={JSON.stringify([id, key, origin.share])} id={id} origin={origin} account={key} />
}

function Session(scope: Scope) {
  const { id, origin, account } = scope
  const { share, version } = origin
  const [offer, setOffer] = useState<Offer | null>(null)
  const [showName, setShowName] = useState(shareNameHere)
  function chooseNameSharing(enabled: boolean) {
    setShowName(enabled)
    try {
      if (enabled) pageStorage().removeItem(HIDE_NAME)
      else pageStorage().setItem(HIDE_NAME, '1')
    } catch { /* Keep the choice for this visit if storage is unavailable. */ }
  }
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === HIDE_NAME && event.newValue === '1') setShowName(false)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const [viewers, setViewers] = useState<ViewerList | null>()
  useEffect(() => {
    if (!viewers) return
    const timeout = setTimeout(() => setViewers(null), 15000)
    return () => clearTimeout(timeout)
  }, [viewers])
  const [enabledControl, enableControl] = useState(false)
  const [turn, setTurn] = useState<Turn>({ busy: false, requests: [] })
  const [review, setReview] = useState<Model | null>(null)
  const [problem, setProblem] = useState('')
  const [base, setBase] = useState<Model | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [phase, setPhase] = useState<Phase | null>(null)
  const [view, display] = useState<Model | null>(null)
  const connection = useRef<ReturnType<typeof stream> | null>(null)
  const active = phase === 'connecting' || phase === 'live' || phase === 'reconnecting'
  useEffect(() => {
    if (phase || confirm) return
    let gone = false
    let busy = false
    let enabled = false
    const target = { id, account, origin: { share, version } }
    async function refresh() {
      if (gone || busy || !enabled || document.hidden) return
      busy = true
      try {
        const next = await offerFor(target)
        if (!gone && current(target)) setOffer(next)
      } catch { if (!gone) setOffer(null) }
      finally { busy = false }
    }
    void askShareService().then(reply => {
      enabled = reply.ok && reply.value.liveSessions === true
      if (!gone) enableControl(reply.ok && reply.value.liveControl === true)
      void refresh()
    })
    const timer = setInterval(() => void refresh(), 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => { gone = true; clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [id, share, version, account, phase, confirm])

  useEffect(() => {
    const end = () => connection.current?.stop('ended')
    window.addEventListener('pagehide', end)
    return () => { window.removeEventListener('pagehide', end); connection.current?.stop() }
  }, [])
  useEffect(() => {
    if (!active || !offer?.owner) return
    return useDiagram.subscribe((state, before) => {
      if (state.model !== before.model) connection.current?.changed()
    })
  }, [active, offer])

  const staged = !!review || (active && (!offer?.owner || !!turn.control?.g || !!turn.changing))
  const dialogOpen = confirm || staged
  useEffect(() => {
    if (!dialogOpen) return
    // React Flow handles deletion outside the editor shortcut handler. Keep the
    // underlying selection safe even if a remote edit briefly leaves focus on body.
    function guard(event: KeyboardEvent) {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', guard, true)
    return () => window.removeEventListener('keydown', guard, true)
  }, [dialogOpen])

  if (!offer) return null
  function begin(choice: Offer) {
    setConfirm(false)
    setPhase('connecting')
    connection.current = stream({
      showName, viewers: setViewers,
      turn: enabledControl ? setTurn : undefined, review: enabledControl ? setReview : undefined,
      share, madeAt: choice.madeAt, session: choice.session,
      token: force => firebaseAuth().idToken(force),
      current: () => current(scope) && originMadeAtOf(id) === choice.madeAt,
      drawing: () => useDiagram.getState().model, display, status: setPhase,
    })
  }
  function leave() {
    connection.current?.stop()
    connection.current = null
    setTurn({ busy: false, requests: [] })
    setReview(null)
    setProblem('')
    setBase(null)
    setViewers(undefined)
    display(null)
    setOffer(null)
    setPhase(null)
  }
  const controls = phase === 'live' && enabledControl && <HandOff turn={turn} owner={offer.owner} send={action => {
    if (action.type === 'grant' && !turn.control?.g) setBase(useDiagram.getState().model)
    connection.current?.command(action)
  }} />
  function keep() {
    if (!review || !base || !current(scope) || originMadeAtOf(id) !== offer?.madeAt ||
        !useDiagram.getState().commitDraft(base, retain(base, review))) {
      setProblem('Your original changed or has protected links. Nothing was overwritten.')
      return
    }
    leave()
  }
  if (staged) {
    const workspace = document.querySelector('.app > .app__body')
    return workspace && createPortal(
      <LiveView viewers={phase === 'live' ? viewers : undefined} model={review ?? view} status={words[phase!]} version={version} owner={offer.owner}
        actions={review ? <>
          <span>{base && summary(base, review)} Nothing published.</span>
          <button className="button button--primary" onClick={keep}>Keep edits in my copy</button>
          {problem && <span role="alert">{problem}</span>}
          {turn.notice && <span role="status">{turn.notice}</span>}
        </> : controls}
        edit={phase === 'live' && turn.control?.you && !turn.changing ? (before, next) => connection.current?.edit(before, next) : undefined}
        preventExit={!!turn.control && (offer.owner ? !turn.control.you || turn.busy : turn.control.you && turn.busy)}
        exit={review ? 'Discard edits' : offer.owner ? 'End session' : undefined}
        leave={offer.owner && !review ? () => connection.current?.end() : leave} />,
      workspace,
    )
  }
  return (
    <section className="live-strip" aria-label="Live session">
      <span role="status"><Radio size={16} aria-hidden="true" />
        {phase ? words[phase] : offer.owner ? 'Team link' : 'The owner is sharing live'}
        {!phase && !offer.owner && ' · Everyone in this session sees the viewer count.'}
        {phase === 'live' && offer.owner && ' · Sharing unpublished changes'}
      </span>
      {!phase && !offer.owner && <label>
        <input type="checkbox" name="live-show-name" checked={showName} onChange={event => chooseNameSharing(event.target.checked)} />
        Show my profile name to everyone in this session
      </label>}
      {phase === 'live' && offer.owner && <Viewers list={viewers} />}
      {controls}
      {!phase && (offer.owner
        ? <button className="button" onClick={() => setConfirm(true)}>Start live session</button>
        : <button className="button button--primary" onClick={() => begin(offer)}>Join live view</button>)}
      {confirm && <Dialog title="Share this drawing live?" onClose={() => setConfirm(false)}>
        <p>{offer.workspace ? 'Anyone in this Workspace with the link' : 'People who can open this team link'} can see this drawing and your unpublished changes, including block notes and settings. Anyone granted access during the session can join too. {enabledControl ? 'You can grant control to one guest at a time. Confirm their guest number before allowing edits.' : 'Only you can edit.'}</p>
        <p>Comments, external links and private evidence stay out. Ending the session does not publish a version.</p>
        <div className="dialog__actions">
          <button className="button" onClick={() => setConfirm(false)}>Cancel</button>
          <button className="button button--primary" onClick={() => begin(offer)}>Start sharing live</button>
        </div>
      </Dialog>}
      {active && offer.owner && <button className="button" disabled={!!turn.control && (!turn.control.you || turn.busy)} onClick={() => connection.current?.end()}>End session</button>}
      {phase && !active && <>
        {turn.notice && <span>{turn.notice}</span>}
        {phase === 'ended' && offer.owner && hasPublishBase(id) &&
          <button className="button" onClick={() => { leave(); useUi.getState().setPublishing(true) }}>Publish update</button>}
        <button className="button" onClick={leave}>Dismiss</button>
      </>}
    </section>
  )
}
