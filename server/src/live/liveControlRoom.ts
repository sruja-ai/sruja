import { LIVE_CLOSE, LIVE_LIMITS, type LiveClientMessage, type LiveControlMessage } from '../../../src/io/liveSession.ts'
import { faultText } from '../http.ts'
import { holdsControl, LEASE_MS, type LiveDeps, type Peer, type Room } from './liveAdmit.ts'
import { catchUp, confirmAccess, type CatchUpHost } from './liveCatchUp.ts'
import { accountKey, controlLabel, declineControl, expireRequests, grantControl, renewControl, requestControl, returnControl, withdrawControl } from './liveControl.ts'
import { FrameRate } from './liveRules.ts'
import { sessionDoc, sessionOf, type LiveSession } from './liveRecords.ts'

/*
 * Control of the drawing as each instance applies it to its own sockets. The store says who holds control and what
 * waits (`liveControl.ts`); the watch of the session brings each change here, and every socket bound to the session is
 * brought into line with it: told once per generation who controls, set to write on from where the session is, and told
 * what became of its request. A socket that comes to hold control is brought up to the session first, through its last
 * frame, and told only then: a watch can skip deliveries, so told first it would write on from a diagram that lacks
 * what was kept meanwhile. A socket just admitted is told the same by its admission, before the watch has spoken.
 * Nothing here decides who holds control: every change is the store's, and a frame is authorized there, in its own
 * transaction, whatever this instance last heard.
 */

export type ControlHost = CatchUpHost & { date: () => Date }

const fault = (error: unknown) => console.error('live session fault', faultText(error))
const CONTROL_TYPES: readonly LiveControlMessage['type'][] = ['request', 'grant', 'decline', 'release', 'take']

export const isControlMessage = (message: LiveClientMessage): message is LiveControlMessage => CONTROL_TYPES.includes(message.type as LiveControlMessage['type'])

/** The session a socket is bound to, as the room last heard it, where it is running: undefined where the room has not heard of it or it has ended. */
function running(peer: Peer): LiveSession | undefined {
  const session = peer.room.session
  return session && session.id === peer.session && session.end === undefined ? session : undefined
}

/** Whether the document, as given, names this socket as the one that writes: the controller's key, or the owner where nobody controls. */
const holdsNow = (peer: Peer, session: LiveSession): boolean => (session.controller ? session.controller.key === peer.key : peer.role === 'writer')

/**
 * Brings one socket into line with who holds control. One that comes to hold control, or that held it through a
 * transfer its instance heard of only as one delivery, writes on from where the session is: the numbers it kept itself
 * are worth nothing now, since frames may have been kept meanwhile. A socket that stopped holding it reads on from
 * where its own frames stopped, so it is not sent back what it kept.
 */
function syncControl(peer: Peer, session: LiveSession): void {
  const mine = holdsNow(peer, session)
  if (mine && peer.controlG !== session.controlGen) {
    peer.writtenN = session.n
    peer.writtenBaseN = session.baseN
    peer.rate ??= new FrameRate(LIVE_LIMITS.framesPerSecond, LIVE_LIMITS.burst)
  }
  if (!mine && peer.controlG !== undefined) peer.sentN = Math.max(peer.sentN, peer.writtenN)
  if (mine) peer.heldControl = true
  peer.controlG = mine ? session.controlGen : undefined
}

/** Tells one socket who controls the drawing now, once per generation, with `you` only where it holds control. With control off the socket is only brought into line. */
function tellControl(hub: ControlHost, peer: Peer, session: LiveSession, again = false): void {
  // A generation no newer than the last this socket was told of says nothing new, and brings nothing to line.
  if (!again && peer.toldG !== undefined && peer.toldG >= session.controlGen) return
  syncControl(peer, session)
  if (!hub.deps.control || !peer.who || peer.session !== session.id) return
  peer.toldG = session.controlGen
  hub.say(peer, { type: 'control', holder: session.controller ? 'reader' : 'owner', you: peer.controlG !== undefined, ...(session.controller ? { label: session.controller.label } : {}), g: session.controlGen, n: session.n })
}

/** Tells the owner which requests wait, once per change and whenever asked again. An empty list is not sent to an owner told nothing before. */
function tellRequests(hub: ControlHost, peer: Peer, session: LiveSession, again = false): void {
  if (!hub.deps.control || peer.role !== 'writer' || !peer.who || peer.session !== session.id) return
  const waiting = session.requests.map((one) => one.id).join()
  if (!again && waiting === peer.toldRequests) return
  if (!waiting && peer.toldRequests === undefined) return
  peer.toldRequests = waiting
  hub.say(peer, { type: 'requests', pending: session.requests.map((one) => ({ id: one.id, label: one.label, at: one.at.toISOString() })) })
}

/** A reader's request is no longer waiting: granted, which its `control` says; declined by the owner; or run out. */
function settled(hub: ControlHost, peer: Peer, session: LiveSession): void {
  const id = peer.requestId
  const ranOut = peer.requestExpiresAt !== undefined && hub.now() >= peer.requestExpiresAt
  peer.requestId = undefined
  peer.requestExpiresAt = undefined
  // Granted, the reader is told by its `control` alone.
  if (!hub.deps.control || session.controller?.key === peer.key) return
  hub.say(peer, { type: 'request', id, state: ranOut ? 'expired' : 'declined' })
}

/** A socket just admitted is told who controls the session, and the owner what waits. */
export function admitted(hub: ControlHost, peer: Peer, session: LiveSession): void {
  tellControl(hub, peer, session)
  tellRequests(hub, peer, session)
}

/**
 * The session as its watch last has it, applied to every socket bound to it. What waits is told first, to everyone. A
 * socket that comes to hold control by this delivery, or whose generation moves under it, is brought up to the session
 * through its last frame before it is told: told first, it would write on from a diagram that lacks the frames kept
 * while the watch skipped deliveries.
 */
export async function reconcileControl(hub: ControlHost, room: Room, session: LiveSession): Promise<void> {
  const bound = () => [...room.peers].filter((peer) => peer.who && peer.session === session.id)
  for (const peer of bound()) {
    const id = peer.requestId
    if (id && !session.requests.some((one) => one.id === id)) {
      // A watch can skip the request entirely. Its absence alone cannot distinguish
      // a decline from a delivery that predates the request.
      if (session.controller?.key === peer.key) settled(hub, peer, session)
      else {
        const current = sessionOf((await sessionDoc(hub.deps.db, room.id).get()).data?.())
        if (room.session !== session || room.finishing) return
        if (current?.id === session.id && peer.requestId === id && room.peers.has(peer)
          && !current.requests.some((one) => one.id === id)) settled(hub, peer, current)
      }
    }
    tellRequests(hub, peer, session)
  }
  for (const peer of bound()) {
    if (holdsNow(peer, session) && peer.controlG !== session.controlGen && peer.sentN < session.n) await catchUp(hub, room, peer, session)
    // A newer delivery, or the room's end, came meanwhile: that brings every socket into line, this one included.
    if (room.session !== session || room.finishing) return
    if (holdsNow(peer, session) && peer.sentN < session.n) continue
    if (room.peers.has(peer)) tellControl(hub, peer, session)
  }
}

/** A reader's socket is going: control and its request go with it, by the key it holds, only where the session still says they are its. A request the owner granted just as the socket went is returned by the key alone. What this could not return, its lease or the sweep does. */
export async function leaveControl(db: LiveDeps['db'], peer: Peer, date: () => Date): Promise<void> {
  if (peer.controlG === undefined && !peer.requestId && peer.room.session?.controller?.key !== peer.key) return
  const leaving = { session: peer.session, key: peer.key }
  // Withdraw first so a grant cannot race in after the return. A socket key
  // never reconnects, including while catch-up has yet to assign controlG.
  if (peer.requestId) await withdrawControl(db, peer.room.id, leaving).catch(fault)
  await returnControl(db, peer.room.id, leaving, date()).catch(fault)
}

/** What time ends of control, on every instance: a grant's lease is renewed by its holder's instance, or, having run out, returned by whichever instance finds it so, never renewed again; a request nobody answered in time is removed and its reader told. */
export async function sweepControl(hub: Pick<ControlHost, 'deps' | 'say' | 'date' | 'now'>, room: Room, session: LiveSession, at: number): Promise<void> {
  const { deps, date, say } = hub
  const controller = session.controller
  if (controller && controller.expiresAt.getTime() <= at) {
    await returnControl(deps.db, room.id, { session: session.id, leaseOut: true }, date()).catch(fault)
  } else if (controller && controller.expiresAt.getTime() - at < LEASE_MS / 2) {
    const holder = [...room.peers].find((peer) => holdsControl(peer) && peer.key === controller.key)
    if (holder) await renewControl(deps.db, room.id, { session: session.id, key: holder.key, g: holder.controlG! }, date(), LEASE_MS).catch(fault)
  }
  if (session.requests.length === 0) return
  for (const peer of [...room.peers]) {
    if (peer.requestId === undefined || peer.requestExpiresAt === undefined || peer.requestExpiresAt > at || session.controller?.key === peer.key) continue
    const id = peer.requestId
    peer.requestId = undefined
    peer.requestExpiresAt = undefined
    say(peer, { type: 'request', id, state: 'expired' })
  }
  if (session.requests.some((one) => one.expiresAt.getTime() <= at)) await expireRequests(deps.db, room.id, session.id, date()).catch(fault)
}

const refusedAsk = (hub: ControlHost, peer: Peer) => hub.say(peer, { type: 'request', state: 'unavailable' })

/** A reader asks for control. Asked again while its request waits, it is answered with that request. */
async function ask(hub: ControlHost, peer: Peer): Promise<void> {
  const session = running(peer)
  if (!session || !peer.who || peer.controlG !== undefined || session.ownerUid === peer.who.uid) return refusedAsk(hub, peer)
  const waiting = session.requests.find((one) => one.id === peer.requestId)
  if (waiting) return hub.say(peer, { type: 'request', id: waiting.id, label: waiting.label, state: 'pending' })
  // The link is read again where the room's word on it has grown old: a request is a small write, and made on the same footing as a frame.
  if (peer.requestId !== undefined || !(await confirmAccess(hub, peer.room)) || !running(peer)) return refusedAsk(hub, peer)
  const kept = await requestControl(hub.deps.db, peer.room.id, { session: session.id, key: peer.key, account: accountKey(session.id, peer.who.uid), label: controlLabel(session.id, peer.key) }, hub.date())
    .catch((error: unknown) => { fault(error); return 'unavailable' as const })
  if (kept === 'unavailable' || !running(peer)) return peer.room.peers.has(peer) ? refusedAsk(hub, peer) : undefined
  peer.requestId = kept.id
  peer.requestExpiresAt = kept.expiresAt.getTime()
  // The socket went while its request was being kept: the request goes with it, as any other would.
  if (!peer.room.peers.has(peer)) return void (await leaveControl(hub.deps.db, peer, hub.date))
  hub.say(peer, { type: 'request', id: kept.id, label: kept.label, state: 'pending' })
}

/** The session the owner may give control of, checked again against the link where the room's word on it has grown old. */
async function givable(hub: ControlHost, peer: Peer): Promise<LiveSession | undefined> {
  const session = running(peer)
  if (!session || peer.writer === undefined || !(await confirmAccess(hub, peer.room)) || !peer.room.peers.has(peer)) return undefined
  return running(peer)
}

/** What the owner is told where nothing came of a change it asked: who holds control and what waits, as they are now. */
function toldAgain(hub: ControlHost, peer: Peer, control: boolean): void {
  const now = peer.room.session
  if (!now || !peer.room.peers.has(peer)) return
  // A repeat response cannot grant a new turn ahead of reconcileControl.
  if (control && (!holdsNow(peer, now) || peer.sentN >= now.n)) tellControl(hub, peer, now, true)
  tellRequests(hub, peer, now, true)
}

/** The owner lets the requester write. Where nothing was given, the owner is told what waits now. */
async function grant(hub: ControlHost, peer: Peer, id: string): Promise<void> {
  const failed = () => {
    if (!peer.room.peers.has(peer)) return
    hub.say(peer, { type: 'grant-refused', id })
    toldAgain(hub, peer, false)
  }
  const session = await givable(hub, peer)
  if (!session) return failed()
  const given = await grantControl(hub.deps.db, peer.room.id, { session: session.id, writer: peer.writer!, id }, hub.date(), LEASE_MS).catch((error: unknown) => { fault(error); return { ok: false as const, why: 'gone' as const } })
  // Given, the watch tells every socket, the owner too.
  if (!given.ok) failed()
}

/** The owner refuses one request. */
async function decline(hub: ControlHost, peer: Peer, id: string): Promise<void> {
  const session = await givable(hub, peer)
  if (!session) return
  const removed = await declineControl(hub.deps.db, peer.room.id, { session: session.id, writer: peer.writer!, id }, hub.date()).catch((error: unknown) => { fault(error); return false })
  if (!removed) toldAgain(hub, peer, false)
}

/** The owner takes control back at once. Where it was not taken, the owner is told again who holds it. */
async function take(hub: ControlHost, peer: Peer): Promise<void> {
  const session = running(peer)
  if (!session || peer.writer === undefined) return
  const taken = await returnControl(hub.deps.db, peer.room.id, { session: session.id, writer: peer.writer }, hub.date()).catch((error: unknown) => { fault(error); return { ok: false as const, why: 'gone' as const } })
  if (!taken.ok) toldAgain(hub, peer, true)
}

/** The reader holding control hands it back, once every frame it sent before has been kept or refused: control is not returned over a write of its own still in the queue. Where it did not hold it, it is told again who does. */
async function release(hub: ControlHost, peer: Peer): Promise<void> {
  await peer.writing
  const session = running(peer)
  if (!session || peer.controlG === undefined) return toldAgain(hub, peer, true)
  const released = await returnControl(hub.deps.db, peer.room.id, { session: session.id, key: peer.key, g: peer.controlG }, hub.date()).catch(fault)
  if (!released?.ok) toldAgain(hub, peer, true)
}

/** One control message from a signed-in socket. With control off the owner alone writes: a reader's ask is refused, nothing else is done, and a reader's other message is out of turn. */
export async function onControlMessage(hub: ControlHost, peer: Peer, message: LiveControlMessage): Promise<void> {
  const owner = peer.role === 'writer'
  if (!hub.deps.control) {
    if (message.type === 'request') return refusedAsk(hub, peer)
    return owner ? undefined : hub.drop(peer, LIVE_CLOSE.refused)
  }
  switch (message.type) {
    case 'request':
      return peer.role === 'reader' ? ask(hub, peer) : refusedAsk(hub, peer)
    case 'release':
      return peer.role === 'reader' ? release(hub, peer) : undefined
    // Publishing, access and the end of the session stay the owner's; so do these.
    case 'grant':
      return owner ? grant(hub, peer, message.id) : hub.drop(peer, LIVE_CLOSE.refused)
    case 'decline':
      return owner ? decline(hub, peer, message.id) : hub.drop(peer, LIVE_CLOSE.refused)
    case 'take':
      return owner ? take(hub, peer) : hub.drop(peer, LIVE_CLOSE.refused)
  }
}
