import { LIVE_CLOSE, LIVE_LIMITS, type LiveClientMessage, type LiveControl, type LiveControlMessage, type LiveRequests, type LiveRequestState, type LiveServerMessage, type ViewerList } from '../io/liveSession.ts'
import { SHARE_MAX_BYTES, sharePath } from '../io/shareProtocol.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'
import type { Model } from '../model/types.ts'
import { applyChanges, bytes, frameFor, liveDrawing, readDrawing } from './drawing.ts'

export type Phase = 'connecting' | 'live' | 'reconnecting' | 'ended' | 'denied' | 'unavailable' | 'taken' | 'large'
export type Turn = {
  control?: LiveControl
  requests: LiveRequests['pending']
  request?: LiveRequestState
  busy: boolean
  changing?: boolean
  notice?: string
}
export type StreamOptions = {
  share: string
  madeAt: string
  session?: string
  showName?: boolean
  turn?(state: Turn): void
  review?(model: Model): void
  viewers?(list: ViewerList | null): void
  token(force: boolean): Promise<string | null>
  current(): boolean
  drawing(): Model
  display(model: Model | null): void
  status(phase: Phase): void
}

// A single owner, a single outstanding write. A reader can reconnect only to the session they chose.
export function stream(opts: StreamOptions) {
  const owner = !opts.session
  let socket: WebSocket | undefined
  let stopped = false
  let attempts = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  let sent: Model | null = null
  let pending: Model | null = null
  let n = 0
  let dirty = false
  let force = false
  let started = false
  let retries = 0
  let lastFrame: LiveClientMessage | undefined
  let session = opts.session
  let control: LiveControl | undefined
  let requests: Turn['requests'] = []
  let request: LiveRequestState | undefined
  let notice: string | undefined
  let draft: Model | null = null
  let changing = false
  let granting: string | undefined
  const staged = () => !owner || !!control?.g
  const writer = () => control ? control.you && n >= control.n : owner
  const busy = () => !!pending || dirty || changing
  function announce() {
    opts.turn?.({ control, requests, request, notice, changing, busy: busy() })
  }
  function reset() {
    if (draft && (dirty || pending)) notice = 'Unconfirmed edits were dropped. Check the last accepted drawing.'
    clearTimeout(timer)
    timer = undefined
    pending = draft = null
    changing = dirty = force = started = false
    control = request = lastFrame = undefined
    requests = []
    opts.viewers?.(null)
    announce()
  }
  function command(action: LiveControlMessage) {
    if (!socket || !control || stopped || !active(socket)) return
    if (action.type === 'grant' || action.type === 'release') {
      if (!writer() || busy()) return
      changing = true
      if (action.type === 'grant') granting = action.id
      watch(socket)
      announce()
    }
    send(socket, action)
  }
  function edit(base: Model, next: Model) {
    if (!socket || !active(socket) || !staged() || !writer() || changing || base !== (draft ?? sent)) return
    draft = next
    opts.display(next)
    schedule()
  }

  function detach() {
    clearTimeout(timer)
    clearTimeout(deadline)
    const old = socket
    socket = undefined
    old?.close()
  }
  // Closing the socket is irreversible. A voluntary end must wait for the
  // owner's control message, queued after all outstanding guest edits.
  function end() {
    if (!owner || stopped || (control && (!writer() || busy()))) return
    stop('ended')
  }
  function stop(phase?: Phase) {
    if (stopped) return
    stopped = true
    if (owner && started && socket?.readyState === 1) socket.send(JSON.stringify({ type: 'end' }))
    detach()
    if (phase && owner && staged() && sent && opts.current() && phase !== 'denied') opts.review?.(sent)
    const incomplete = owner && staged() && (!writer() || busy()) && phase !== 'denied'
    reset()
    if (incomplete) {
      notice = 'The connection ended before synchronization. This local preview may be missing edits.'
      announce()
    }
    if (phase) {
      opts.display(null)
      opts.status(phase)
    }
  }
  function active(ws: WebSocket) {
    if (stopped || socket !== ws) return false
    if (!opts.current()) { stop('denied'); return false }
    return true
  }
  function reconnect() {
    detach()
    if (owner || attempts >= 5) return stop('unavailable')
    reset()
    sent = null
    n = 0
    opts.display(null)
    opts.status('reconnecting')
    timer = setTimeout(connect, Math.min(8000, 500 * 2 ** attempts++))
  }
  function watch(ws: WebSocket) {
    clearTimeout(deadline)
    deadline = setTimeout(() => { if (active(ws)) reconnect() }, 15000)
  }
  function send(ws: WebSocket, message: LiveClientMessage) {
    if (!active(ws) || ws.readyState !== 1) return
    ws.send(JSON.stringify(message))
  }
  function schedule(delay = 160) {
    if (!writer() || stopped || changing) return
    dirty = true
    announce()
    if (!started || pending || timer || stopped) return
    timer = setTimeout(() => {
      timer = undefined
      const ws = socket
      if (!ws || !active(ws)) return
      dirty = false
      try {
        const next = staged() ? draft ?? sent : liveDrawing(opts.drawing())
        if (!next || !writer()) return
        const frame = frameFor(n + 1, force ? null : sent, next)
        if (!frame) return announce()
        if (bytes(next) > SHARE_MAX_BYTES || bytes(frame) > LIVE_LIMITS.wireBytes) return stop('large')
        force = false
        pending = next
        lastFrame = control ? { ...frame, g: control.g } : frame
        send(ws, lastFrame)
        watch(ws)
      } catch { stop('unavailable') }
    }, delay)
  }
  async function authenticate(ws: WebSocket, renew: boolean) {
    const token = await opts.token(renew)
    if (!active(ws)) return
    if (!token) return stop('denied')
    if (renew) send(ws, { type: 'renew', token })
    else if (opts.session) send(ws, { type: 'join', token, showName: opts.showName === true, session: opts.session, linkMadeAt: opts.madeAt })
    else send(ws, { type: 'start', token, linkMadeAt: opts.madeAt })
  }
  function connect() {
    if (stopped) return
    if (!opts.current()) return stop('denied')
    if (!sharingOn()) return stop('unavailable')
    let ws: WebSocket
    try {
      const url = new URL(shareServiceAddress() + sharePath(opts.share) + '/live')
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = ws = new WebSocket(url)
    } catch { return stop('unavailable') }
    let queue = Promise.resolve()
    watch(ws)
    ws.onopen = () => { void authenticate(ws, false).catch(() => { if (active(ws)) stop('denied') }) }
    ws.onclose = ({ code }) => {
      if (!active(ws)) return
      if (code === LIVE_CLOSE.unauthorized || code === LIVE_CLOSE.forbidden) return stop('denied')
      if (code === LIVE_CLOSE.taken) return stop('taken')
      if (code === LIVE_CLOSE.ended || code === LIVE_CLOSE.unknown) return stop('ended')
      reconnect()
    }
    async function handle(msg: LiveServerMessage) {
      if (!active(ws)) return
      if (msg.type === 'viewers') return opts.viewers?.(msg.list)
      if (msg.type === 'renew') return authenticate(ws, true)
      // A reader's instance can shut down while the owner continues elsewhere.
      if (!owner && msg.type === 'ended' && msg.reason === 'shutdown') return reconnect()
      if (msg.type === 'ended') return stop(msg.reason === 'access' || msg.reason === 'link' ? 'denied' : 'ended')
      if (owner && msg.type === 'started') { session = msg.session; started = true; return schedule(0) }
      if (msg.type === 'request') { notice = undefined; request = msg; return announce() }
      if (msg.type === 'grant-refused' && granting === msg.id) {
        clearTimeout(deadline)
        granting = undefined
        changing = false
        notice = 'Control was not transferred. Check the pending requests.'
        return announce()
      }
      if (msg.type === 'requests') {
        requests = msg.pending
        return announce()
      }
      if (msg.type === 'control') {
        if (control && msg.g < control.g) return
        if (msg.you && msg.n > n) return reconnect()
        if (control && msg.g !== control.g) {
          if (control.you && (pending || dirty)) notice = 'Unconfirmed edits were dropped when control changed.'
          else if (control.you && !owner) notice = changing ? 'Control released.' : 'The owner took back control.'
          else notice = undefined
          clearTimeout(timer)
          timer = undefined
          clearTimeout(deadline)
          pending = draft = null
          dirty = force = false
          retries = 0
        }
        if (changing) clearTimeout(deadline)
        granting = undefined
        control = msg
        changing = false
        if (msg.you) request = undefined
        started = true
        if (staged() && sent) opts.display(draft ?? sent)
        return announce()
      }
      if (msg.type === 'snapshot' || msg.type === 'changes') {
        if (msg.session !== session || msg.n <= n) return
        let view: Model
        if (msg.type === 'snapshot') view = await readDrawing(msg.diagram)
        else if (sent && msg.n === n + 1) view = await applyChanges(sent, msg.changes)
        else return reconnect()
        if (!active(ws)) return
        clearTimeout(deadline)
        n = msg.n
        sent = view
        attempts = 0
        opts.display(view)
        opts.status('live')
        return
      }
      if (!writer()) return
      if (msg.type === 'ack' && pending && msg.n === n + 1) {
        clearTimeout(deadline)
        sent = pending
        if (draft === pending) draft = null
        pending = null
        n = msg.n
        retries = 0
        if (n === 1) opts.status('live')
        if (dirty) schedule()
        else announce()
      }
      if (msg.type === 'snapshot-please') { force = true; schedule() }
      if (msg.type === 'refused') {
        if (msg.n !== undefined && msg.n <= n) return
        if (msg.reason === 'retry' && pending && lastFrame && retries++ < 3) {
          send(ws, lastFrame)
          return watch(ws)
        }
        if (msg.reason === 'size') return stop('large')
        if (msg.reason === 'control') {
          // Stop writing immediately. The session watch delivers the matching handoff.
          changing = true
          announce()
          return watch(ws)
        }
        if (msg.kept !== undefined && msg.kept > n) return reconnect()
        if (++retries > 3 || msg.reason === 'private' || msg.reason === 'shape') return stop('unavailable')
        pending = null
        force = true
        schedule(500)
      }
    }
    ws.onmessage = event => {
      queue = queue.then(() => handle(JSON.parse(event.data))).catch(() => { if (active(ws)) stop('unavailable') })
    }
  }
  connect()
  return { changed: () => { if (!staged()) schedule() }, stop, end, edit, command }
}
