import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { AskRequest } from '../../../src/io/agentAsk.ts'
import { isRecord } from '../../../src/model/guards.ts'
import { MAX_STRING_CHARS, shapeProblems } from '../limits.ts'
import { revisionOf } from '../readInput.ts'
import { CODE_LIFETIME_MS, MAX_PENDING_SUGGESTIONS, MAX_REASON_CHARS, MAX_SOURCE_FILE_CHARS, PAGE_SILENT_MS } from './limits.ts'

/*
 * What one run of the link holds between its two sides: the editor page and the agent's tools.
 * Nothing here touches a file or the network. The page pairs once with a code, and from then on
 * proves itself with the secret that code was exchanged for; the agent's side reads what the page
 * shared and leaves one suggestion for it. A stop empties all of it.
 */

/** What blocks the person has picked, by id. */
export type Selection = { nodes: string[]; edges: string[] }

/** What the page posts to start one turn of an Ask: the page's own `AskRequest`, so the two sides cannot drift apart. `ask.ts` checks the id, the question, the revision and the selection; the prompt is built from what was shared, so its violations are the link's own reading of the drawing and never the request's copy. */
export type AskInput = AskRequest

/** The diagram the page has open, as it is on screen now, with the revision made from it. */
export type OpenDiagram = { name: string; diagram: Record<string, unknown>; selection: Selection; revision: string }

/** A change the agent asks the person to consider. It is held, never applied. */
export type Suggestion = { baseRevision: string; patch: Record<string, unknown>; reason: string; source: { file: string; line?: number } }

export type Pairing = { ok: true; secret: string } | { ok: false; reason: 'refused' | 'stopped' }
export type Shared = { ok: true; revision: string } | { ok: false; reason: 'refused' | 'stopped' }
export type Held = { ok: false; reason: 'refused' | 'stopped' | 'nothing-open' | 'stale' | 'waiting' } | { ok: true; held: Suggestion }

/** What the page proves when it is closed. It is not the shape of a challenge, so `prove` never gives its answer away. */
const LEAVING = 'leaving'
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/
const REVISION = /^sha256:[0-9a-f]{64}$/
const digest = (text: string | Buffer) => createHash('sha256').update(text).digest()

/** Whether two texts say the same thing, in the same time whatever their lengths. */
function sameSecret(given: unknown, expected: Buffer): boolean {
  if (typeof given !== 'string') return false
  return timingSafeEqual(digest(given), expected)
}

const textOf = (value: unknown, limit: number): string | null => (typeof value === 'string' && value.trim() !== '' && value.length <= limit ? value : null)

function selectionOf(value: unknown): Selection | null {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return null
  const { nodes, edges } = value
  return nodes.every((id) => typeof id === 'string') && edges.every((id) => typeof id === 'string') ? { nodes: [...nodes], edges: [...edges] } : null
}

/** The open diagram the page shared, or null when it is not one. */
function openDiagramOf(value: unknown): Omit<OpenDiagram, 'revision'> | null {
  if (!isRecord(value) || shapeProblems(value).length > 0) return null
  const name = textOf(value.name, MAX_STRING_CHARS)
  const diagram = value.diagram
  const selection = selectionOf(value.selection)
  if (name === null || !isRecord(diagram) || selection === null || !blocksOf(diagram)) return null
  return { name, diagram, selection }
}

/** Whether the diagram's blocks and connections are each an object, which is the least a diagram is. */
function blocksOf(diagram: Record<string, unknown>): boolean {
  const { nodes, edges } = diagram
  return Array.isArray(nodes) && Array.isArray(edges) && nodes.every(isRecord) && edges.every(isRecord)
}

/** A whole suggestion, or null. What it would do to the diagram is checked by the tool that takes it, against the diagram's packs. */
function suggestionOf(value: unknown): Suggestion | null {
  if (!isRecord(value) || shapeProblems(value).length > 0) return null
  const { baseRevision, patch, reason, source } = value
  if (typeof baseRevision !== 'string' || !REVISION.test(baseRevision) || !isRecord(patch)) return null
  const why = textOf(reason, MAX_REASON_CHARS)
  if (why === null || !isRecord(source)) return null
  const file = textOf(source.file, MAX_SOURCE_FILE_CHARS)
  if (file === null) return null
  const line = source.line
  if (line !== undefined && (typeof line !== 'number' || !Number.isSafeInteger(line) || line < 1)) return null
  return { baseRevision, patch, reason: why, source: { file, ...(line === undefined ? {} : { line }) } }
}

class Session {
  readonly #code = randomBytes(24).toString('base64url')
  readonly #codeHash = digest(this.#code)
  // Made at the pairing and handed out there, once: only its hash is ever kept, so nothing can leak what is not held.
  #secretHash: Buffer | null = null
  readonly #bornAt: number
  readonly #file: string
  #now: () => number
  #fileRevision: string | null = null
  #paired = false
  #seenAt = 0
  #left = false
  #stopped = false
  #opened: OpenDiagram | null = null
  #waiting: { suggestion: Suggestion; suggestionId: string }[] = []
  #onPair = new Set<() => void>()
  #onUnshare = new Set<() => void>()

  onUnshare(listener: () => void): () => void {
    this.#onUnshare.add(listener)
    return () => { this.#onUnshare.delete(listener) }
  }

  #onStop = new Set<() => void>()

  constructor(file: string, now: () => number) {
    this.#file = file
    this.#now = now
    this.#bornAt = now()
  }

  /** The path of the one diagram file the link serves, as the command was given it. */
  get file(): string {
    return this.#file
  }

  /** The revision of that file as the link last read or wrote it, or null before either. */
  get fileRevision(): string | null {
    return this.#fileRevision
  }

  /** Notes the revision of the file as the link last read or wrote it. */
  fileIs(revision: string): void {
    if (!this.#stopped) this.#fileRevision = revision
  }

  /** Hears, once, that the session was stopped. Returns what stops it hearing that. */
  onStop(listener: () => void): () => void {
    this.#onStop.add(listener)
    return () => {
      this.#onStop.delete(listener)
    }
  }

  /** The one-time code the page's address carries. */
  get code(): string {
    return this.#code
  }

  /** How much longer the code stands, in milliseconds: nothing once it has expired. */
  get codeTimeLeft(): number {
    return Math.max(0, CODE_LIFETIME_MS - (this.#now() - this.#bornAt))
  }

  /** Hears, once, that a page paired with the code. A refused code is not heard. */
  onPair(listener: () => void): void {
    this.#onPair.add(listener)
  }

  get stopped(): boolean {
    return this.#stopped
  }

  get paired(): boolean {
    return this.#paired
  }

  /** Whether the linked page was closed, or has not asked for anything for so long that it must have been. */
  get pageGone(): boolean {
    return this.#paired && (this.#left || this.#now() - this.#seenAt >= PAGE_SILENT_MS)
  }

  /** What the page shared, or null when it shared nothing or is gone. */
  get opened(): OpenDiagram | null {
    return this.pageGone ? null : this.#opened
  }

  /** The suggestion waiting for the person, or null when none does. */
  get suggestion(): Suggestion | null {
    return this.#waiting[0]?.suggestion ?? null
  }

  /** Only the paired editor clears suggestions. The agent's tools keep their original shape. */
  get suggestionForPage(): (Suggestion & { suggestionId: string }) | null {
    const waiting = this.#waiting[0]
    return waiting ? { ...waiting.suggestion, suggestionId: waiting.suggestionId } : null
  }

  pair(code: unknown): Pairing {
    if (this.#stopped) return { ok: false, reason: 'stopped' }
    // The same answer for a wrong code, a used one and an old one, so nothing can be told apart.
    if (this.#paired || this.#now() - this.#bornAt > CODE_LIFETIME_MS || !sameSecret(code, this.#codeHash)) return { ok: false, reason: 'refused' }
    const secret = randomBytes(32).toString('base64url')
    this.#secretHash = digest(secret)
    this.#paired = true
    this.#seenAt = this.#now()
    for (const listener of this.#onPair) listener()
    this.#onPair.clear()
    return { ok: true, secret }
  }

  /** Whether a request carries the session's secret, which only the pairing can have handed out. Before it, nothing does. */
  authorize(secret: unknown): boolean {
    const isPage = !this.#stopped && this.#secretHash !== null && sameSecret(secret, this.#secretHash)
    if (isPage) this.#seenAt = this.#now()
    return isPage
  }

  /**
   * Proves to the page that this is the command it paired with, by the HMAC of its challenge keyed by the secret's hash.
   * Returns null before the pairing, after a stop, or for a challenge that is not 32 random bytes as base64url.
   */
  prove(challenge: unknown): string | null {
    if (this.#stopped || this.#secretHash === null || typeof challenge !== 'string' || !CHALLENGE.test(challenge)) return null
    return createHmac('sha256', this.#secretHash).update(challenge).digest('base64url')
  }

  /** Whether the page said that it closed. That is final: a request still on its way then cannot share again. */
  get left(): boolean {
    return this.#left
  }

  /** Hears that the page was closed, so the agent can no longer read what it shared. Returns false without the page's proof. */
  leave(proof: unknown): boolean {
    if (this.#stopped || this.#secretHash === null || !sameSecret(proof, digest(createHmac('sha256', this.#secretHash).update(LEAVING).digest('base64url')))) return false
    this.#left = true
    this.unshare()
    return true
  }

  share(value: unknown): Shared {
    if (this.#stopped || this.#left) return { ok: false, reason: 'stopped' }
    const open = openDiagramOf(value)
    if (open === null) return { ok: false, reason: 'refused' }
    // The name is part of what is open: renaming the diagram is an edit like any other.
    this.#opened = { ...open, revision: revisionOf(new TextEncoder().encode(JSON.stringify([open.name, open.diagram]))) }
    return { ok: true, revision: this.#opened.revision }
  }

  /** Takes back what the page shared, so nothing is open to the agent until the page shares again. A suggestion that waits is left for the person. */
  unshare(): void {
    if (this.#stopped) return
    this.#opened = null
    for (const listener of this.#onUnshare) listener()
  }

  hold(value: unknown): Held {
    if (this.#stopped) return { ok: false, reason: 'stopped' }
    const suggestion = suggestionOf(value)
    if (suggestion === null) return { ok: false, reason: 'refused' }
    const opened = this.opened
    if (opened === null) return { ok: false, reason: 'nothing-open' }
    if (suggestion.baseRevision !== opened.revision) return { ok: false, reason: 'stale' }
    // A suggestion made against a diagram that is no longer open cannot be taken as it was, so it makes room; one still current waits for the person.
    this.#waiting = this.#waiting.filter((waiting) => waiting.suggestion.baseRevision === opened.revision)
    if (this.#waiting.length >= MAX_PENDING_SUGGESTIONS) return { ok: false, reason: 'waiting' }
    this.#waiting.push({ suggestion, suggestionId: randomUUID() })
    return { ok: true, held: suggestion }
  }

  /** A late clear cannot remove a replacement for the same revision. Older pages send only the revision. */
  clearSuggestion(baseRevision: unknown, suggestionId?: unknown): boolean {
    const before = this.#waiting.length
    this.#waiting = this.#waiting.filter((waiting) => waiting.suggestion.baseRevision !== baseRevision || (suggestionId !== undefined && suggestionId !== waiting.suggestionId))
    return this.#waiting.length < before
  }

  /** Ends the access now: nothing pairs or authorizes afterwards, what was shared is let go, and the listeners hear it once. */
  stop(): void {
    if (this.#stopped) return
    this.#stopped = true
    this.#opened = null
    this.#waiting = []
    this.#fileRevision = null
    for (const listener of this.#onStop) listener()
    this.#onStop.clear()
  }
}

/** A fresh session for one diagram file: a code nobody has seen, a secret nobody has, and nothing shared. `now` gives the clock, for tests. */
export function createLinkSession({ file, now = Date.now }: { file: string; now?: () => number }) {
  return new Session(file, now)
}

export type LinkSession = ReturnType<typeof createLinkSession>
