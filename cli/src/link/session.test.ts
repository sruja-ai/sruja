import { createHash, createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CODE_LIFETIME_MS, MAX_PENDING_SUGGESTIONS, PAGE_SILENT_MS } from './limits.ts'
import { createLinkSession } from './session.ts'

const DIAGRAM = { version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } }], edges: [] }
const FILE = '/work/project/architecture/orders.json'
const OLDER = `sha256:${'0'.repeat(64)}`
const opened = (name = 'orders') => ({ name, diagram: DIAGRAM, selection: { nodes: ['svc'], edges: [] } })
const patch = { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'svc', changes: { props: { instances: 2 } } }] }
const suggestion = (baseRevision: string) => ({ baseRevision, patch, reason: 'Two instances behind the load balancer.', source: { file: 'infra/main.tf', line: 12 } })

describe('the link session', () => {
  it('hands out a code with the session, and exchanges it once for the secret', () => {
    let now = 1_000
    const session = createLinkSession({ file: FILE, now: () => now })
    expect(session.stopped).toBe(false)
    expect(session.code).toMatch(/^[A-Za-z0-9_-]{32,}$/)

    const first = session.pair(session.code)
    expect(first.ok).toBe(true)
    expect(session.authorize((first as { secret: string }).secret)).toBe(true)
    // The same code again is refused, whatever it is paired with.
    expect(session.pair(session.code)).toEqual({ ok: false, reason: 'refused' })
  })

  it('refuses a code after sixty seconds, a wrong code, and a missing one', () => {
    let now = 5_000
    const session = createLinkSession({ file: FILE, now: () => now })
    expect(session.pair('not-the-code')).toEqual({ ok: false, reason: 'refused' })
    expect(session.pair(undefined)).toEqual({ ok: false, reason: 'refused' })
    now += CODE_LIFETIME_MS + 1
    expect(session.pair(session.code)).toEqual({ ok: false, reason: 'refused' })
    expect(session.authorize('anything')).toBe(false)
  })

  it('accepts the code at the last moment before it expires', () => {
    let now = 0
    const session = createLinkSession({ file: FILE, now: () => now })
    now = CODE_LIFETIME_MS
    expect(session.pair(session.code).ok).toBe(true)
  })

  it('refuses every secret but the one it gave out, without failing on length', () => {
    const session = createLinkSession({ file: FILE })
    const { secret } = session.pair(session.code) as { secret: string }
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43,}$/)
    for (const wrong of [secret.slice(1), `${secret}x`, secret.toUpperCase(), '', undefined, 42, null]) {
      expect(session.authorize(wrong), String(wrong)).toBe(false)
    }
    expect(session.authorize(secret)).toBe(true)
  })

  it('lets the agent read nothing from a page that went silent, until the page asks again', () => {
    let now = 0
    const session = createLinkSession({ file: FILE, now: () => now })
    const { secret } = session.pair(session.code) as { secret: string }
    const shared = session.share(opened()) as { revision: string }
    now += PAGE_SILENT_MS - 1
    expect(session.opened).not.toBeNull()
    now += 1
    expect(session.pageGone).toBe(true)
    expect(session.opened).toBeNull()
    expect(session.hold(suggestion(shared.revision))).toEqual({ ok: false, reason: 'nothing-open' })
    // Requests without the secret do not count as the page.
    session.authorize('wrong')
    session.prove('a'.repeat(43))
    expect(session.opened).toBeNull()
    expect(session.authorize(secret)).toBe(true)
    expect(session.opened).not.toBeNull()
  })

  it('drops what was shared when the page closes, and never proves the closing itself', () => {
    const session = createLinkSession({ file: FILE })
    const { secret } = session.pair(session.code) as { secret: string }
    session.share(opened())
    expect(session.prove('leaving')).toBeNull()
    for (const wrong of [undefined, '', secret, session.prove('a'.repeat(43))]) expect(session.leave(wrong)).toBe(false)
    expect(session.opened).not.toBeNull()
    const proof = createHmac('sha256', createHash('sha256').update(secret).digest()).update('leaving').digest('base64url')
    expect(session.leave(proof)).toBe(true)
    // A share that was already on its way does not bring the drawing back.
    expect(session.authorize(secret)).toBe(true)
    expect(session.share(opened())).toEqual({ ok: false, reason: 'stopped' })
    expect(session.opened).toBeNull()
    expect(session.pageGone).toBe(true)
  })

  it('makes a new secret and code for every session, so two sessions cannot read each other', () => {
    const one = createLinkSession({ file: FILE })
    const other = createLinkSession({ file: FILE })
    const mine = one.pair(one.code) as { secret: string }
    expect(other.pair(one.code)).toEqual({ ok: false, reason: 'refused' })
    expect(other.authorize(mine.secret)).toBe(false)
    expect(other.code).not.toBe(one.code)
  })

  it('never tells a caller its code back through a refusal, and has nothing of its own to log', () => {
    const session = createLinkSession({ file: FILE })
    const refused = session.pair('wrong')
    expect(JSON.stringify(refused)).not.toContain(session.code)
    // All it holds is private: a log line that prints the session shows nothing.
    expect(JSON.stringify(session)).toBe('{}')
    expect(Object.values(session)).toEqual([])
    expect(Object.keys(session)).toEqual([])
  })

  it('holds what the page shares of the open diagram, with a revision made from it', () => {
    const session = createLinkSession({ file: FILE })
    expect(session.opened).toBeNull()
    const shared = session.share(opened())
    expect(shared.ok).toBe(true)
    expect(shared).toMatchObject({ revision: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) })
    expect(session.opened).toMatchObject({ name: 'orders', selection: { nodes: ['svc'], edges: [] }, revision: (shared as { revision: string }).revision })
    // The same diagram shared again is the same revision; another diagram is another one.
    expect(session.share(opened())).toEqual(shared)
    expect((session.share(opened('orders v2')) as { revision: string }).revision).not.toBe((shared as { revision: string }).revision)
  })

  it('refuses to share what is not an open diagram, or is past the shape limits', () => {
    const session = createLinkSession({ file: FILE })
    for (const bad of [null, 'text', {}, { diagram: null, name: 'x', selection: { nodes: [], edges: [] } }, opened('x'.repeat(100_001)), { ...opened(), selection: { nodes: 'svc', edges: [] } }]) {
      expect(session.share(bad), JSON.stringify(bad)?.slice(0, 40)).toEqual({ ok: false, reason: 'refused' })
    }
    expect(session.opened).toBeNull()
  })

  it('refuses a shared diagram whose blocks or connections are not objects', () => {
    const session = createLinkSession({ file: FILE })
    for (const diagram of [{ nodes: [null], edges: [] }, { nodes: [], edges: ['e'] }, { nodes: [{}], edges: [7] }, { nodes: [['svc']], edges: [] }]) {
      expect(session.share({ name: 'orders', diagram, selection: { nodes: [], edges: [] } }), JSON.stringify(diagram)).toEqual({ ok: false, reason: 'refused' })
    }
    expect(session.opened).toBeNull()
  })

  it('holds one suggestion against the open revision, and refuses one made against an older diagram', () => {
    const session = createLinkSession({ file: FILE })
    const { revision } = session.share(opened()) as { revision: string }
    expect(session.hold(suggestion(OLDER))).toEqual({ ok: false, reason: 'stale' })
    expect(session.suggestion).toBeNull()
    expect(session.hold(suggestion(revision))).toMatchObject({ ok: true, held: { baseRevision: revision, reason: 'Two instances behind the load balancer.', source: { file: 'infra/main.tf', line: 12 } } })
    expect(session.suggestion).toMatchObject({ baseRevision: revision })
  })

  it(`holds at most ${MAX_PENDING_SUGGESTIONS} suggestion, and lets only a stale one be replaced`, () => {
    const session = createLinkSession({ file: FILE })
    const first = (session.share(opened()) as { revision: string }).revision
    expect(session.hold(suggestion(first)).ok).toBe(true)
    expect(session.hold(suggestion(first))).toEqual({ ok: false, reason: 'waiting' })
    // The person drew on: the waiting suggestion is stale, so a new one against what is open takes its place.
    const second = (session.share(opened('orders v2')) as { revision: string }).revision
    expect(session.hold(suggestion(second))).toMatchObject({ ok: true, held: { baseRevision: second } })
  })

  it('clears the suggestion the person settled, so the agent can make another for the same drawing', () => {
    const session = createLinkSession({ file: FILE })
    const { revision } = session.share(opened()) as { revision: string }
    session.hold(suggestion(revision))
    expect(session.clearSuggestion(OLDER)).toBe(false)
    expect(session.clearSuggestion(undefined)).toBe(false)
    expect(session.suggestion).not.toBeNull()
    expect(session.clearSuggestion(revision)).toBe(true)
    expect(session.suggestion).toBeNull()
    expect(session.hold(suggestion(revision)).ok).toBe(true)
  })

  it('refuses a suggestion when nothing is open, and one that is not whole', () => {
    const session = createLinkSession({ file: FILE })
    expect(session.hold(suggestion(OLDER))).toEqual({ ok: false, reason: 'nothing-open' })
    session.share(opened())
    for (const bad of [null, {}, { ...suggestion(OLDER), reason: '' }, { ...suggestion(OLDER), source: { file: '' } }, { ...suggestion(OLDER), source: { file: 'a.ts', line: 0 } }, { ...suggestion(OLDER), patch: null }]) {
      expect(session.hold(bad), JSON.stringify(bad)).toEqual({ ok: false, reason: 'refused' })
    }
    expect(session.suggestion).toBeNull()
  })

  it('names the file it serves, and the revision the link last read or wrote it with', () => {
    const session = createLinkSession({ file: FILE })
    expect(session.file).toBe(FILE)
    expect(session.fileRevision).toBeNull()
    session.fileIs('sha256:abc')
    expect(session.fileRevision).toBe('sha256:abc')
    session.stop()
    expect(session.fileRevision).toBeNull()
  })

  it('tells its listeners when it is stopped, once, and not before', () => {
    const session = createLinkSession({ file: FILE })
    const heard: number[] = []
    const off = session.onStop(() => heard.push(1))
    session.onStop(() => heard.push(2))
    session.authorize('nothing')
    session.pair('wrong')
    expect(heard).toEqual([])
    session.stop()
    session.stop()
    expect(heard).toEqual([1, 2])
    off()
    session.stop()
    expect(heard).toEqual([1, 2])
  })

  it('tells its listeners when a page paired, once, and not for a refused code', () => {
    const session = createLinkSession({ file: FILE })
    const heard: number[] = []
    session.onPair(() => heard.push(1))
    session.onPair(() => heard.push(2))
    session.pair('wrong')
    expect(heard).toEqual([])
    session.pair(session.code)
    expect(heard).toEqual([1, 2])
    session.stop()
    expect(heard).toEqual([1, 2])
  })

  it('says how much longer its code stands', () => {
    let now = 10_000
    const session = createLinkSession({ file: FILE, now: () => now })
    expect(session.codeTimeLeft).toBe(CODE_LIFETIME_MS)
    now += 15_000
    expect(session.codeTimeLeft).toBe(CODE_LIFETIME_MS - 15_000)
    now += CODE_LIFETIME_MS
    expect(session.codeTimeLeft).toBe(0)
  })

  it('takes back what the page shared, and leaves a suggestion that waits for the person', () => {
    const session = createLinkSession({ file: FILE })
    const { revision } = session.share(opened()) as { revision: string }
    expect(session.hold(suggestion(revision)).ok).toBe(true)

    session.unshare()

    expect(session.opened).toBeNull()
    // Nothing is open to the agent, so nothing can be suggested against it; what waits is still the person's to see.
    expect(session.hold(suggestion(revision))).toEqual({ ok: false, reason: 'nothing-open' })
    expect(session.suggestion?.baseRevision).toBe(revision)
    // Sharing again puts the diagram back as it is now.
    expect(session.share(opened('orders v2'))).toEqual({ ok: true, revision: expect.stringMatching(/^sha256:/) })
    session.stop()
    session.unshare()
    expect(session.opened).toBeNull()
  })

  it('ends at once when stopped: nothing pairs, authorizes, shares or is read afterwards', () => {
    const session = createLinkSession({ file: FILE })
    const { secret } = session.pair(session.code) as { secret: string }
    const { revision } = session.share(opened()) as { revision: string }
    session.hold(suggestion(revision))
    session.stop()
    expect(session.stopped).toBe(true)
    expect(session.authorize(secret)).toBe(false)
    expect(session.pair(session.code)).toEqual({ ok: false, reason: 'stopped' })
    expect(session.share(opened())).toEqual({ ok: false, reason: 'stopped' })
    expect(session.hold(suggestion(revision))).toEqual({ ok: false, reason: 'stopped' })
    // What was shared is gone with the access.
    expect(session.opened).toBeNull()
    expect(session.suggestion).toBeNull()
    session.stop()
  })
})
