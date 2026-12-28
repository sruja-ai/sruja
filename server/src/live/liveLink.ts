import { LIVE_CLOSE, type LiveEnd, type LiveServerMessage } from '../../../src/io/liveSession.ts'
import { faultText } from '../http.ts'
import type { ShareRecord } from '../records.ts'
import { fromData, isLive, isSameLink } from '../shareDocs.ts'
import { mayStay, type CatchingUp } from './liveCatchUp.ts'
import type { LiveTiming, Room } from './liveAdmit.ts'
import { isNewer } from './liveDb.ts'
import { readLink } from './liveRecords.ts'

/*
 * What the room knows of its link, and how it comes to know it. Two roads bring the link: the watch, which delivers
 * each change, and a read, which any admission makes and which the sweep makes again every so often because a watch
 * can stall without a word. Each carries the version of the link it saw, and the room keeps the newest of the two and
 * ignores anything older: a delivery held up on the way never overrules a read that went past it, and a change written
 * after a read is never missed for arriving late. Whatever the room knows is applied to every socket that has signed
 * in, each against the version that let it in.
 */

const fault = (error: unknown) => console.error('live session fault', faultText(error))

/** What the link side needs of the sessions: the store of the links, the clock, and the hub's own words and endings. */
export type Linking = CatchingUp & {
  date: () => Date
  rooms: Map<string, Room>
  timing: LiveTiming
  closeRoom(room: Room): void
  endNow(room: Room, reason: LiveEnd, writerKey?: string, writeEnd?: boolean): void
}

/** Keeps the newest version of the link the room has seen. Delayed watch events never extend the independent read deadline. */
function noteLink(room: Room, link: ShareRecord | null, version: string, readStarted?: number): boolean {
  if (readStarted !== undefined && version !== '' && !isNewer(room.linkVersion, version)) {
    room.verifiedAt = Math.max(room.verifiedAt, readStarted)
  }
  if (!isNewer(version, room.linkVersion)) return false
  room.link = link
  room.linkVersion = version
  return true
}

/** Arms the room's own timer for the link's time, which cuts the session off with or without a write. */
function armExpiry(hub: Linking, room: Room): void {
  clearTimeout(room.expire)
  if (!room.link) return
  // A timer cannot wait more than a browser's int; a link that lives longer is caught by the sweep before then.
  room.expire = setTimeout(() => hub.endNow(room, 'expired'), Math.min(Math.max(0, room.link.expiresAt.getTime() - hub.now()), 2 ** 31 - 1))
  room.expire.unref()
}

/**
 * Checks every signed-in socket in the room against the link as the room knows it. It needs no session the room knows
 * of: a start whose session the watch has not yet delivered is held to the link all the same, and ended by its key.
 * Nothing is checked before the link is known at all.
 */
export function recheck(hub: Linking, room: Room): void {
  if (room.finishing || room.linkVersion === '') return
  const link = room.link
  // A link that is gone is not the one this session was for.
  if (!link) return hub.endNow(room, 'link')
  if (!isLive(link, hub.date())) return hub.endNow(room, 'expired')
  for (const peer of [...room.peers]) {
    if (!peer.who || !peer.link) continue
    if (mayStay(hub, peer)) continue
    const same = isSameLink(link, peer.link)
    if (peer.role === 'writer') return hub.endNow(room, same ? 'access' : 'link', peer.writer)
    hub.say(peer, { type: 'ended', reason: same ? 'access' : 'link' } satisfies LiveServerMessage)
    hub.drop(peer, LIVE_CLOSE.forbidden)
  }
}

/** The link's watch delivered, in a version: a change, its first state, or that the link is gone. An older version than the room has is ignored. */
export function onLink(hub: Linking, room: Room, data: Record<string, unknown> | null, version: string): void {
  // Whatever it says, the watch has spoken: a socket may now be admitted against it.
  room.sawLink()
  if (hub.rooms.get(room.id) !== room) return
  // Without a version the delivery cannot be ordered safely; confirm with a fresh read (fail closed).
  if (version === '') return void revalidate(hub, room)
  // Older than what the room has, by the store's own version: held up on the way, and read past since.
  if (!noteLink(room, data ? fromData(room.id, data) : null, version)) return
  armExpiry(hub, room)
  recheck(hub, room)
}

/** A read of the link, by an admission or by the sweep: the room keeps the newest version it has seen and checks everyone in it against what it knows. */
export function sawLinkRead(hub: Linking, room: Room, record: ShareRecord | null, version: string, started: number): void {
  if (noteLink(room, record, version, started)) armExpiry(hub, room)
  recheck(hub, room)
}

/**
 * Reads the link for the whole room, as its watch can stall without a word. One read at a time, shared by concurrent
 * callers, and bounded: one that fails, or does not come back in time, leaves the room unable to vouch for anyone in
 * it, and the room is ended rather than go on delivering. A reader-only instance ends nothing in the session store.
 */
export function revalidate(hub: Linking, room: Room): Promise<void> {
  if (room.finishing || hub.rooms.get(room.id) !== room) return Promise.resolve()
  if (room.revalidating) return room.revalidating
  const run = (async () => {
    let timer: NodeJS.Timeout | undefined
    let timedOut = false
    const started = hub.now()
    try {
      const read = await Promise.race([
        readLink(hub.deps.linkDb, room.id).catch((error: unknown) => {
          // Retry UNAVAILABLE once inside the original deadline. Never retry a refusal.
          if (error instanceof Error && 'code' in error && error.code === 14 &&
              !timedOut && !room.finishing && hub.rooms.get(room.id) === room && hub.now() - started < hub.timing.linkReadMs) {
            return readLink(hub.deps.linkDb, room.id)
          }
          throw error
        }).catch((error: unknown) => {
          fault(error)
          return null
        }),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true
            resolve(null)
          }, hub.timing.linkReadMs)
          timer.unref()
        }),
      ])
      clearTimeout(timer)
      if (room.finishing || hub.rooms.get(room.id) !== room) return
      if (read === null || read.version === '') {
        const writer = [...room.peers].find((peer) => peer.role === 'writer' && peer.writer !== undefined)
        return hub.endNow(room, 'fault', writer?.writer, writer !== undefined)
      }
      sawLinkRead(hub, room, read.record, read.version, started)
    } finally {
      room.revalidating = undefined
    }
  })()
  room.revalidating = run
  return run
}
