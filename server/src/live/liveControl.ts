import { createHash } from 'node:crypto'
import { LIVE_LIMITS } from '../../../src/io/liveSession.ts'
import type { Who } from '../http.ts'
import type { LiveDb } from './liveDb.ts'
import { isRunning, sessionDoc, sessionOf, type LiveControlRequest } from './liveRecords.ts'

/*
 * What is written about control of the drawing, and how a participant is named while it is. Each change is one
 * transaction on the session document, read and written under its own condition, so two instances can grant, take back
 * or release at once and exactly one of them lands. Nothing here reads the link: who may open it is the reader's own
 * instance's to check, by the watch of the link, and a grant to a reader who lost the link is returned as soon as that
 * instance hears of it. A grant also carries a lease, so one whose holder's instance went silent is returned by
 * whichever instance notices, as a session's lease is.
 */

/** How long a request waits for the owner's answer. */
export const REQUEST_MS = LIVE_LIMITS.requestSeconds * 1000

/** A reader's account as a request keeps it: hashed with the session, so two tabs of one account are told from two accounts without the document holding an account. */
export const accountKey = (sessionId: string, uid: string): string => createHash('sha256').update(sessionId).update(uid).digest('hex')

/**
 * What a reader is called in the control messages: the profile name they share, as the viewer list shows it, or a
 * number from the session and the account that names no one outside this session. Never the address, never the account.
 */
export function controlLabel(sessionId: string, who: Who, showName: boolean | undefined): string {
  const name = who.displayName?.trim()
  if (showName && name && !name.includes('@') && name.length <= LIVE_LIMITS.labelChars) return name
  const number = Number.parseInt(createHash('sha256').update('guest').update(sessionId).update(who.uid).digest('hex').slice(0, 6), 16) % 1_000_000
  return `Guest ${number}`
}

/** What a change of control came to: the generation it made, or why none. */
export type ControlWrite = { ok: true; g: number } | { ok: false; why: 'gone' | 'busy' | 'held' }

/**
 * A reader asks for control. Kept as the one request of that socket and of that account, among at most
 * `LIVE_LIMITS.requests` waiting, or `'unavailable'` where the session is not running, the account is the owner's own,
 * the socket holds control already, another tab of the account is waiting, or the list is full. A socket that asks
 * again while its request waits is answered with that request.
 */
export function requestControl(db: LiveDb, linkId: string, ask: { session: string; key: string; account: string; label: string }, now: Date): Promise<LiveControlRequest | 'unavailable'> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== ask.session || !isRunning(current, now)) return 'unavailable'
    const waiting = current.requests.filter((one) => one.expiresAt > now)
    const mine = waiting.find((one) => one.key === ask.key)
    if (mine) return mine
    if (current.controller?.key === ask.key || waiting.some((one) => one.account === ask.account) || ask.account === accountKey(current.id, current.ownerUid) || waiting.length >= LIVE_LIMITS.requests) return 'unavailable'
    const request: LiveControlRequest = { id: crypto.randomUUID(), key: ask.key, account: ask.account, label: ask.label, at: now, expiresAt: new Date(now.getTime() + REQUEST_MS) }
    await tx.update(doc, { requests: [...waiting, request] })
    return request
  }, 'single-read')
}

/**
 * The owner lets the requester write. `'gone'` where the request is no longer waiting or the session is not the owner's
 * to give; `'busy'` where another reader holds control, which the owner takes back first. The grant names the socket
 * that asked and a generation one past the last, and carries its own lease.
 */
export function grantControl(db: LiveDb, linkId: string, give: { session: string; writer: string; id: string }, now: Date, leaseMs: number): Promise<ControlWrite> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== give.session || current.writer !== give.writer || !isRunning(current, now)) return { ok: false, why: 'gone' }
    if (current.controller) return { ok: false, why: 'busy' }
    const request = current.requests.find((one) => one.id === give.id && one.expiresAt > now)
    if (!request) return { ok: false, why: 'gone' }
    const g = current.controlGen + 1
    await tx.update(doc, {
      controlGen: g, controller: { key: request.key, label: request.label, g, expiresAt: new Date(now.getTime() + leaseMs) },
      requests: current.requests.filter((one) => one.id !== give.id),
    })
    return { ok: true, g }
  }, 'single-read')
}

/** The owner refuses one request. False where it is no longer waiting, or the session is not the owner's. */
export function declineControl(db: LiveDb, linkId: string, refuse: { session: string; writer: string; id: string }, now: Date): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== refuse.session || current.writer !== refuse.writer || !isRunning(current, now) || !current.requests.some((one) => one.id === refuse.id)) return false
    await tx.update(doc, { requests: current.requests.filter((one) => one.id !== refuse.id) })
    return true
  }, 'single-read')
}

/** A reader that asked and is going takes its request with it, by the socket that asked. False where none was waiting. */
export function withdrawControl(db: LiveDb, linkId: string, ask: { session: string; key: string }): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== ask.session || !current.requests.some((one) => one.key === ask.key)) return false
    await tx.update(doc, { requests: current.requests.filter((one) => one.key !== ask.key) })
    return true
  }, 'single-read')
}

/**
 * Returns control to the owner, each way only where the document still says so: a reader that releases it or whose
 * socket went, by the key it holds and the generation it heard (the key alone where it went before hearing a grant);
 * a lease that has run out, by whichever instance notices; the owner that takes it back, which is `'held'` where it
 * holds control already. Every return is one more generation.
 */
export function returnControl(db: LiveDb, linkId: string, which: { session: string } & ({ key: string; g?: number } | { leaseOut: true } | { writer: string }), now: Date): Promise<ControlWrite> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== which.session || !isRunning(current, now)) return { ok: false, why: 'gone' }
    if ('key' in which && (current.controller?.key !== which.key || (which.g !== undefined && current.controller.g !== which.g))) return { ok: false, why: 'gone' }
    if ('leaseOut' in which && (!current.controller || current.controller.expiresAt > now)) return { ok: false, why: 'gone' }
    if ('writer' in which) {
      if (current.writer !== which.writer) return { ok: false, why: 'gone' }
      if (!current.controller) return { ok: false, why: 'held' }
    }
    const g = current.controlGen + 1
    await tx.update(doc, { controlGen: g, controller: db.deleteField })
    return { ok: true, g }
  }, 'single-read')
}

/**
 * Moves a grant's lease forward, only where that reader still holds control at that generation and neither lease has
 * run out: a renewal after that would bring back a grant every other instance is right to return.
 */
export function renewControl(db: LiveDb, linkId: string, hold: { session: string; key: string; g: number }, now: Date, leaseMs: number): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== hold.session || current.controller?.key !== hold.key || current.controller.g !== hold.g || current.controller.expiresAt <= now || !isRunning(current, now)) return false
    await tx.update(doc, { controller: { ...current.controller, expiresAt: new Date(now.getTime() + leaseMs) } })
    return true
  }, 'single-read')
}

/** Removes requests whose time has run out, as any instance finds them. False where none had. */
export function expireRequests(db: LiveDb, linkId: string, session: string, now: Date): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const doc = sessionDoc(db, linkId)
    const current = sessionOf((await tx.get(doc)).data?.())
    if (!current || current.id !== session || !current.requests.some((one) => one.expiresAt <= now)) return false
    await tx.update(doc, { requests: current.requests.filter((one) => one.expiresAt > now) })
    return true
  }, 'single-read')
}
