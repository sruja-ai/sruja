import { LIVE_CLOSE, LIVE_LIMITS, type LiveClientMessage, type LiveServerMessage, type ViewerList } from '../io/liveSession.ts'
import { SHARE_MAX_BYTES, sharePath } from '../io/shareProtocol.ts'
import { shareServiceAddress, sharingOn } from '../io/shareRequest.ts'
import type { Model } from '../model/types.ts'
import { applyChanges, bytes, frameFor, liveDrawing, readDrawing } from './drawing.ts'

export type Phase = 'connecting' | 'live' | 'reconnecting' | 'ended' | 'denied' | 'unavailable' | 'taken' | 'large'
export type StreamOptions = {
  share: string
  madeAt: string
  session?: string
  showName?: boolean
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

  function detach() {
    clearTimeout(timer)
    clearTimeout(deadline)
    const old = socket
    socket = undefined
    old?.close()
  }
  function stop(phase?: Phase) {
    if (stopped) return
    stopped = true
    if (owner && started && socket?.readyState === 1) socket.send(JSON.stringify({ type: 'end' }))
    detach()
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
    opts.display(null)
    if (owner || attempts >= 5) return stop('unavailable')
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
    dirty = true
    if (!started || pending || timer || stopped) return
    timer = setTimeout(() => {
      timer = undefined
      const ws = socket
      if (!ws || !active(ws)) return
      dirty = false
      try {
        const next = liveDrawing(opts.drawing())
        const frame = frameFor(n + 1, force ? null : sent, next)
        if (!frame) return
        if (bytes(next) > SHARE_MAX_BYTES || bytes(frame) > LIVE_LIMITS.wireBytes) return stop('large')
        force = false
        pending = next
        send(ws, frame)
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
    let received = 0
    let view: Model | null = null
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
      if (owner) {
        if (msg.type === 'started') { started = true; schedule(0) }
        if (msg.type === 'ack' && pending && msg.n === n + 1) {
          clearTimeout(deadline)
          sent = pending
          pending = null
          n = msg.n
          retries = 0
          if (n === 1) opts.status('live')
          if (dirty) schedule()
        }
        if (msg.type === 'snapshot-please') { force = true; schedule() }
        if (msg.type === 'refused') {
          if (msg.reason === 'size') return stop('large')
          if (++retries > 3 || msg.reason === 'private' || msg.reason === 'shape') return stop('unavailable')
          if (msg.kept !== undefined) n = msg.kept
          pending = null
          force = true
          schedule(500)
        }
        return
      }
      if (msg.type !== 'snapshot' && msg.type !== 'changes') return
      if (msg.session !== opts.session || msg.n <= received) return
      if (msg.type === 'snapshot') view = await readDrawing(msg.diagram)
      else if (view && msg.n === received + 1) view = await applyChanges(view, msg.changes)
      else return reconnect()
      if (!active(ws)) return
      clearTimeout(deadline)
      received = msg.n
      attempts = 0
      opts.display(view)
      opts.status('live')
    }
    ws.onmessage = event => {
      queue = queue.then(() => handle(JSON.parse(event.data))).catch(() => { if (active(ws)) stop('unavailable') })
    }
  }
  connect()
  return { changed: () => schedule(), stop }
}
