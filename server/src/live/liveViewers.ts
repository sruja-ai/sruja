import { createHash } from 'node:crypto'
import { LIVE_LIMITS, type ViewerList } from '../../../src/io/liveSession.ts'
import type { Room } from './liveAdmit.ts'
import { mayStay, type CatchUpHost } from './liveCatchUp.ts'
import { LIVE_COLLECTION, isRunning } from './liveRecords.ts'

// One short-lived report per instance and room in the separate, TTL-managed database.
// A report never touches the session document, the published link, or its history.
const FRESH_MS = 20_000
type Entry = { key: string; name?: string }
type Report = { id: string; last?: string; refresh: number; pending?: Promise<void> }

export function viewerReports(hub: CatchUpHost, track: (work: Promise<void>) => unknown) {
  const reports = new WeakMap<Room, Report>()
  const collection = hub.deps.db.collection(LIVE_COLLECTION)
  function remove(room: Room) {
    const report = reports.get(room)
    if (!report) return
    reports.delete(room)
    // A write that was already in flight must land before deletion. TTL handles a lost instance.
    track(Promise.resolve(report.pending).then(async () => {
      if (report.last) await collection.doc(report.id).delete()
    }).catch(() => {}))
  }

  async function refresh(room: Room, report: Report) {
    const session = room.session
    if (!session) return
    const current = () => reports.get(room) === report && !room.finishing && !room.revalidating &&
      room.session?.id === session.id && isRunning(room.session, new Date(hub.now())) &&
      hub.now() - room.verifiedAt < hub.timing.linkFreshMs
    if (!current()) return
    const peers = [...room.peers].filter(peer => peer.session === session.id && mayStay(hub, peer))
    if (!peers.length) return
    const readers = new Map<string, Entry>()
    for (const peer of peers) {
      const who = peer.who
      if (!who || peer.role !== 'reader' || who.uid === session.ownerUid) continue
      const previous = readers.get(who.uid)
      const entry: Entry = { key: createHash('sha256').update(session.id).update(who.uid).digest('hex') }
      const name = who.displayName?.trim()
      // One private tab keeps this account private across all instances.
      if ((!previous || previous.name) && peer.showName && name && !name.includes('@') && name.length <= LIVE_LIMITS.labelChars) entry.name = name
      readers.set(who.uid, entry)
    }
    const at = hub.now()
    const data = JSON.stringify([...readers.values()])
    const doc = collection.doc(report.id)
    if (readers.size && (data !== report.last || at >= report.refresh)) {
      await doc.set({ viewing: session.id, data, at, expiresAt: new Date(at + FRESH_MS) })
      report.last = data
      report.refresh = at + FRESH_MS / 2
    } else if (!readers.size && report.last) {
      await doc.delete()
      report.last = undefined
    }
    let list: ViewerList | null = null
    try {
      const result = await collection.where('viewing', '==', session.id).get()
      if (hub.now() - at >= FRESH_MS) return
      const all = new Map<string, string>()
      for (const row of result.docs) {
        const saved = row.data()
        if (typeof saved.at !== 'number' || saved.at + FRESH_MS <= hub.now() || typeof saved.data !== 'string') continue
        for (const { key, name } of JSON.parse(saved.data) as Entry[]) {
          all.set(key, all.get(key) === '' ? '' : name ?? '')
        }
      }
      list = { count: all.size, names: [...all.values()].filter(Boolean).sort() }
    } catch { /* An unavailable list is distinct from an empty one. */ }
    if (!current()) return
    for (const peer of peers) {
      if (!room.peers.has(peer) || peer.session !== session.id || !mayStay(hub, peer)) continue
      if (peer.role === 'reader' || (peer.role === 'writer' && peer.writer === session.writer)) {
        hub.say(peer, { type: 'viewers', list })
      }
    }
  }

  // Presence is best effort. A slow database must never hold up the access sweep.
  function update(room: Room) {
    if (room.finishing || !room.session || ![...room.peers].some(peer => peer.who)) return remove(room)
    let report = reports.get(room)
    if (!report) {
      report = { id: 'viewers-' + crypto.randomUUID(), refresh: 0 }
      reports.set(room, report)
    }
    if (report.pending) return
    report.pending = refresh(room, report).catch(() => {}).finally(() => { report.pending = undefined })
    track(report.pending)
  }
  return { update, remove }
}
