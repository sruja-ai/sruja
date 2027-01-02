import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { encryptShare } from './shareCrypto.ts'
import { addTeamHook, listTeamHooks, removeTeamHook, sendTeamShare, testTeamHook } from './teamPublish.ts'
import {
  askShareService,
  endShare,
  fetchShare,
  fetchTeamHead,
  fetchTeamShare,
  fetchTeamVersion,
  fetchTeamVersions,
  linkTo,
  linkToHere,
  linkTargetIn,
  systemInLink,
  listWatching,
  newShareId,
  newShareWord,
  sendShare,
  sharedLinkIn,
  sharingOn,
  shareFetchIs,
  shareServiceIs,
  unwatchTeam,
  watchTeam,
  shareRefusalReason,
} from './share.ts'
import type { Refusal } from './share.ts'

const SERVICE = 'https://share.example'
const ID = 'abcdefghijklmnop'
const KEY = 'k'.repeat(43)
const WORD = 'w'.repeat(43)

/** What the share service is asked, and what it answers, without a line between. */
function line(answer: (request: Request) => Response | Promise<Response>) {
  const asked: Request[] = []
  shareFetchIs(async (input, init) => {
    const request = new Request(input, init)
    asked.push(request)
    return answer(request)
  })
  return asked
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sealed = (text = '{}') => encryptShare(new TextEncoder().encode(text))

beforeEach(() => {
  shareServiceIs(SERVICE)
})

afterEach(() => {
  shareFetchIs(fetch)
  shareServiceIs(null)
})

describe('the link of a share', () => {
  it('is this page, with the share and its key after the #, where no server sees them', () => {
    expect(linkTo('https://sruja-ai.github.io/?utm=chat#old', { id: ID, key: KEY })).toBe(`https://sruja-ai.github.io/?utm=chat#s=${ID}&k=${KEY}`)
    expect(linkTo('https://sruja-ai.github.io/sruja/index.html', { id: ID, key: KEY })).toBe(`https://sruja-ai.github.io/sruja/index.html#s=${ID}&k=${KEY}`)
  })

  it('leaves the local route out of the link it builds', () => {
    expect(linkTo(`https://sruja.ai/?system=s1&diagram=d1&utm=chat`, { id: ID, key: KEY })).toBe(`https://sruja.ai/?utm=chat#s=${ID}&k=${KEY}`)
    expect(linkTo(`https://sruja.ai/?system=s1&diagram=d1`, { id: ID, key: null })).toBe(`https://sruja.ai/#s=${ID}`)
  })

  it('drops the sender language while keeping the other query parameters', () => {
    expect(linkTo('https://sruja.ai/?lang=es&utm=chat', { id: ID, key: KEY })).toBe(`https://sruja.ai/?utm=chat#s=${ID}&k=${KEY}`)
    expect(linkTo('https://sruja.ai/?utm=chat&lang=es', { id: ID, key: null })).toBe(`https://sruja.ai/?utm=chat#s=${ID}`)
  })

  it.each(['about', 'questions', 'flows', 'changes'] as const)('shares %s only with the target in the fragment', lens => {
    const link = linkToHere('https://sruja.ai/?system=mine&diagram=local&lens=changes&overview=review', { id: ID, key: KEY }, { diagram: 'f1', block: 'b1', lens })!
    expect(new URL(link).search).toBe('')
    expect(linkTargetIn(new URL(link).hash)).toEqual({ diagram: 'f1', block: 'b1', lens })
    expect(linkTargetIn('#d=f1&lens=unknown')).toEqual({ diagram: 'f1' })
  })

  it('names the system the diagram belongs to, when it is given', () => {
    const link = linkToHere('https://sruja.ai/', { id: ID, key: KEY }, { diagram: 'f1', block: 'b1', system: 's1' })
    expect(link).toBe(`https://sruja.ai/#s=${ID}&k=${KEY}&sys=s1&d=f1&b=b1`)
    expect(systemInLink(`#s=${ID}&k=${KEY}&sys=s9&d=f1`)).toBe('s9')
    expect(systemInLink(`#s=${ID}`)).toBeNull()
    // The link's own target still reads, system or no.
    expect(linkTargetIn(`#s=${ID}&sys=s1&d=f1&b=b1`)).toEqual({ diagram: 'f1', block: 'b1', system: 's1' })
    expect(linkTargetIn(`#s=${ID}&d=f1`)).toEqual({ diagram: 'f1' })
  })

  it('is found again in what follows the #, in either order', () => {
    expect(sharedLinkIn(`#s=${ID}&k=${KEY}`)).toEqual({ id: ID, key: KEY })
    expect(sharedLinkIn(`#k=${KEY}&s=${ID}`)).toEqual({ id: ID, key: KEY })
  })

  it('is not found in an address with something else there, or with a share that is not whole. A team id alone is whole', () => {
    for (const hash of ['', '#', '#old', `#k=${KEY}`, `#s=short&k=${KEY}`, `#s=${ID}&k=short`, `#s=${ID}&k=${KEY}more`, '#s=short']) {
      expect(sharedLinkIn(hash), hash).toBeNull()
    }
  })

  it('has a name sixteen characters long and a word forty-three, unlike any other', () => {
    const names = new Set(Array.from({ length: 50 }, newShareId))
    const words = new Set(Array.from({ length: 50 }, newShareWord))

    expect(names.size).toBe(50)
    expect(words.size).toBe(50)
    expect([...names].every((name) => /^[A-Za-z0-9_-]{16}$/.test(name))).toBe(true)
    expect([...words].every((word) => /^[A-Za-z0-9_-]{43}$/.test(word))).toBe(true)
  })
})

describe('whether a link can be offered at all', () => {
  it('is so where a share service is set up for this page', () => {
    expect(sharingOn('https://sruja-share-xxxxx-uc.a.run.app/')).toBe(true)
    expect(sharingOn('http://127.0.0.1:8791')).toBe(true)
    expect(sharingOn('http://localhost:8791/')).toBe(true)
  })

  it('is not where none is, or where the address is not one a word can be sent to', () => {
    for (const service of ['', 'not an address', 'http://share.example', 'ftp://share.example']) {
      expect(sharingOn(service), JSON.stringify(service)).toBe(false)
    }
  })

  it('is asked of the service set for the app', () => {
    expect(sharingOn()).toBe(true)

    shareServiceIs('')

    expect(sharingOn()).toBe(false)
  })
})

describe('asking the share service', () => {
  it('is asked at its own address, with the path of the share', async () => {
    shareServiceIs(`${SERVICE}/`)
    const asked = line(() => new Response(new Uint8Array([1, 2, 3])))

    expect(await fetchShare(ID)).toEqual({ ok: true, value: new Uint8Array([1, 2, 3]) })
    expect(asked.map((request) => [request.method, request.url])).toEqual([['GET', `${SERVICE}/s/${ID}`]])
  })

  it('says a share is not there when the service says so', async () => {
    line(() => json(404, { error: 'none' }))

    expect(await fetchShare(ID)).toEqual({ ok: false, reason: 'none' })
  })

  it('says nothing answered when nothing does', async () => {
    shareFetchIs(async () => {
      throw new TypeError('no line')
    })

    expect(await fetchShare(ID)).toEqual({ ok: false, reason: 'no-answer' })
  })

  it('says nothing answered when no service is set up', async () => {
    shareServiceIs('')

    expect(await fetchShare(ID)).toEqual({ ok: false, reason: 'no-answer' })
  })

  it('says the answer was no good when the service is unwell', async () => {
    line(() => new Response('later', { status: 503 }))

    expect(await fetchShare(ID)).toEqual({ ok: false, reason: 'bad-answer' })
  })

  it('is told what it asks and allows', async () => {
    const asked = line(() => json(200, { turnstile: '0x4AAA', maxBytes: 524288, days: 365 }))

    expect(await askShareService()).toEqual({ ok: true, value: { turnstile: '0x4AAA', maxBytes: 524288, days: 365 } })
    expect(asked[0]?.url).toBe(`${SERVICE}/config`)
  })

  it('is told that it asks nothing where the service does not say', async () => {
    line(() => json(200, { maxBytes: 524288, days: 365 }))

    expect(await askShareService()).toEqual({ ok: true, value: { turnstile: null, maxBytes: 524288, days: 365 } })
  })

  it('is told nothing when the answer will not read', async () => {
    line(() => new Response('not this'))

    expect(await askShareService()).toEqual({ ok: false, reason: 'bad-answer' })
  })
})

describe('sending a share', () => {
  it('goes with the word in a header and the sealed bytes as they are', async () => {
    const asked = line(() => json(201, { id: ID, expiresAt: '2027-12-12T09:30:00.000Z' }))
    const { bytes } = await sealed('{"diagrams":[]}')

    expect(await sendShare({ id: ID, bytes, word: WORD }, null, null)).toEqual({ ok: true, value: { expiresAt: '2027-12-12T09:30:00.000Z' } })
    const request = asked[0]!
    expect(request?.method).toBe('PUT')
    expect(request?.url).toBe(`${SERVICE}/s/${ID}`)
    // The key is in no header and in no body: only sealed bytes leave.
    expect([...request.headers]).toEqual([
      ['content-type', 'application/octet-stream'],
      ['x-sruja-edit', WORD],
    ])
    expect([...new Uint8Array(await request.arrayBuffer())]).toEqual([...bytes])
  })

  it('carries the proof of a person where one was given', async () => {
    const asked = line(() => json(201, { id: ID, expiresAt: '2027-12-12T09:30:00.000Z' }))
    const { bytes } = await sealed()

    await sendShare({ id: ID, bytes, word: WORD }, 'a-proof', null)

    expect(asked[0]?.headers.get('X-Sruja-Proof')).toBe('a-proof')
  })

  it('carries the bearer of a signed-in person where one was given', async () => {
    const asked = line(() => json(201, { id: ID, expiresAt: '2027-12-12T09:30:00.000Z' }))
    const { bytes } = await sealed()

    await sendShare({ id: ID, bytes, word: WORD }, null, 'a-token')

    expect(asked[0]?.headers.get('Authorization')).toBe('Bearer a-token')
  })

  it("gives the service's reason when it keeps nothing", async () => {
    line(() => json(403, { error: 'proof' }))
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null, null)).toEqual({ ok: false, reason: 'proof' })
  })

  it("gives the service's reason when what was sent was not shaped as a seal", async () => {
    line(() => json(400, { error: 'shape' }))
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null, null)).toEqual({ ok: false, reason: 'shape' })
  })

  it('says the answer was no good when the service keeps it and says nothing useful', async () => {
    line(() => json(201, { id: ID }))
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null, null)).toEqual({ ok: false, reason: 'bad-answer' })
  })

  it('says nothing answered when the line goes before the answer', async () => {
    shareFetchIs(async () => {
      throw new TypeError('no line')
    })
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null, null)).toEqual({ ok: false, reason: 'no-answer' })
  })
})

describe('ending a share', () => {
  it('is asked with the word alone', async () => {
    const asked = line(() => new Response(null, { status: 204 }))

    expect(await endShare(ID, WORD)).toEqual({ ok: true, value: undefined })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('X-Sruja-Edit')])).toEqual([['DELETE', `${SERVICE}/s/${ID}`, WORD]])
  })

  it('is refused with another word', async () => {
    line(() => json(403, { error: 'word' }))

    expect(await endShare(ID, WORD)).toEqual({ ok: false, reason: 'word' })
  })

  it('is as good as done for a share that is not there', async () => {
    line(() => json(404, { error: 'none' }))

    expect(await endShare(ID, WORD)).toEqual({ ok: true, value: undefined })
  })
})

describe('publishing a team link', () => {
  const share = { title: 'Team link', days: 90 as const, diagram: { blocks: [] }, note: 'Added a queue', summary: '+ A queue', lastSeen: 3 as number | null }

  it('sends the note, the summary and the version it last saw, in If-Match', async () => {
    const asked = line(() => json(200, { id: ID, expiresAt: '2027-12-12T09:30:00.000Z', mode: 'team', version: 4 }))

    expect(await sendTeamShare(ID, { ...share }, 'a-token')).toEqual({
      ok: true,
      value: { id: ID, expiresAt: '2027-12-12T09:30:00.000Z', mode: 'team', version: 4 },
    })
    const request = asked[0]!
    expect(request.method).toBe('PUT')
    expect(request.url).toBe(`${SERVICE}/s/${ID}`)
    expect(request.headers.get('Authorization')).toBe('Bearer a-token')
    expect(request.headers.get('Content-Type')).toBe('application/json')
    expect(request.headers.get('If-Match')).toBe('3')
    expect(await request.json()).toEqual({ title: 'Team link', days: 90, diagram: { blocks: [] }, note: 'Added a queue', summary: '+ A queue' })
  })

  it('carries the moment of the publish where the answer has one, and no If-Match where it has seen nothing', async () => {
    const asked = line(() => json(201, { id: ID, expiresAt: '2027-12-12T09:30:00.000Z', mode: 'team', version: 1, publishedAt: '2026-12-15T09:30:00.000Z' }))

    expect(await sendTeamShare(ID, { ...share, lastSeen: null }, 'a-token')).toEqual({
      ok: true,
      value: { id: ID, expiresAt: '2027-12-12T09:30:00.000Z', mode: 'team', version: 1, publishedAt: '2026-12-15T09:30:00.000Z' },
    })
    expect(asked[0]?.headers.get('If-Match')).toBeNull()
  })

  it('says the publish was beaten where the service says a newer one exists', async () => {
    line(() => json(409, { error: 'version' }))

    expect(await sendTeamShare(ID, { ...share }, 'a-token')).toEqual({ ok: false, reason: 'version' })
  })
})

describe('reading a team link', () => {
  it('is asked with the bearer, and the answer carries the version published', async () => {
    const asked = line(() => json(200, { diagram: { blocks: [] }, expiresAt: '2027-12-12T09:30:00.000Z', title: 'Team link', version: 7 }))

    expect(await fetchTeamShare(ID, 'a-token')).toEqual({
      ok: true,
      value: { diagram: { blocks: [] }, expiresAt: '2027-12-12T09:30:00.000Z', title: 'Team link', version: 7 },
    })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('Authorization')])).toEqual([['GET', `${SERVICE}/s/${ID}`, 'Bearer a-token']])
  })

  it('says the answer was no good where it has no moment of expiry', async () => {
    line(() => json(200, { diagram: { blocks: [] }, title: 'Team link', version: 7 }))

    expect(await fetchTeamShare(ID, 'a-token')).toEqual({ ok: false, reason: 'bad-answer' })
  })
})

describe('the head and the versions of a team link', () => {
  it('asks the head with the bearer, and says the newest version with its note', async () => {
    const asked = line(() => json(200, { version: 9, publishedAt: '2026-12-15T09:30:00.000Z', note: 'Added a queue' }))

    expect(await fetchTeamHead(ID, 'a-token')).toEqual({ ok: true, value: { version: 9, publishedAt: '2026-12-15T09:30:00.000Z', note: 'Added a queue' } })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('Authorization')])).toEqual([['GET', `${SERVICE}/s/${ID}/head`, 'Bearer a-token']])
  })

  it('lists the versions, each with who published it and what changed', async () => {
    const asked = line(() =>
      json(200, { versions: [{ n: 2, publishedAt: '2026-12-15T09:30:00.000Z', publishedBy: 'a@example.com', note: 'Added a queue', summary: '+ A queue' }] }),
    )

    expect(await fetchTeamVersions(ID, 'a-token')).toEqual({
      ok: true,
      value: [{ n: 2, publishedAt: '2026-12-15T09:30:00.000Z', publishedBy: 'a@example.com', note: 'Added a queue', summary: '+ A queue' }],
    })
    expect(asked.map((request) => [request.method, request.url])).toEqual([['GET', `${SERVICE}/s/${ID}/versions`]])
  })

  it('opens one version, with its diagram', async () => {
    const asked = line(() =>
      json(200, { diagram: { blocks: [] }, version: 2, note: 'Added a queue', publishedAt: '2026-12-15T09:30:00.000Z', publishedBy: 'a@example.com', summary: '+ A queue' }),
    )

    expect(await fetchTeamVersion(ID, 2, 'a-token')).toEqual({
      ok: true,
      value: { diagram: { blocks: [] }, note: 'Added a queue', publishedAt: '2026-12-15T09:30:00.000Z', publishedBy: 'a@example.com', summary: '+ A queue' },
    })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('Authorization')])).toEqual([['GET', `${SERVICE}/s/${ID}/versions/2`, 'Bearer a-token']])
  })
})

describe('watching a team link', () => {
  it('is watched with a put and unwatched with a delete, on the bearer', async () => {
    const asked = line((request) => (request.method === 'PUT' ? json(200, { watching: true }) : new Response(null, { status: 204 })))

    expect(await watchTeam(ID, 'a-token')).toEqual({ ok: true, value: undefined })
    expect(await unwatchTeam(ID, 'a-token')).toEqual({ ok: true, value: undefined })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('Authorization')])).toEqual([
      ['PUT', `${SERVICE}/s/${ID}/watch`, 'Bearer a-token'],
      ['DELETE', `${SERVICE}/s/${ID}/watch`, 'Bearer a-token'],
    ])
  })

  it('lists what this person watches, each with how far behind it is', async () => {
    const asked = line(() =>
      json(200, { watching: [{ id: ID, title: 'Team link', latestVersion: 4, lastSeenVersion: 2, note: 'Added a queue', publishedAt: '2026-12-15T09:30:00.000Z' }] }),
    )

    expect(await listWatching('a-token')).toEqual({
      ok: true,
      value: [{ id: ID, title: 'Team link', latestVersion: 4, lastSeenVersion: 2, note: 'Added a queue', publishedAt: '2026-12-15T09:30:00.000Z' }],
    })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('Authorization')])).toEqual([['GET', `${SERVICE}/me/watching`, 'Bearer a-token']])
  })

  it('reads a landing on the head, the history, one version and the Watching list, and ignores a malformed one', async () => {
    const landing = { diagram: 'top', block: 'q' }
    line((request) => {
      if (request.url.endsWith('/head')) return json(200, { version: 2, publishedAt: '2026-12-15T09:30:00.000Z', note: 'n', landing })
      if (request.url.endsWith('/versions')) {
        return json(200, {
          versions: [
            { n: 1, publishedAt: '2026-12-15T09:00:00.000Z', publishedBy: 'a@example.com', note: '', summary: '', landing: 42 },
            { n: 2, publishedAt: '2026-12-15T09:30:00.000Z', publishedBy: 'a@example.com', note: 'n', summary: '+ Q', landing },
          ],
        })
      }
      if (request.url.endsWith('/versions/2')) {
        return json(200, { diagram: { blocks: [] }, note: 'n', publishedAt: '2026-12-15T09:30:00.000Z', publishedBy: 'a@example.com', summary: '+ Q', landing })
      }
      return json(200, {
        watching: [
          { id: ID, title: 'Good', latestVersion: 2, lastSeenVersion: 1, summary: '+ Q', publishedAt: '2026-12-15T09:30:00.000Z', landing },
          { id: 'bbcdefghijklmnop', title: 'Bad', latestVersion: 2, lastSeenVersion: 1, summary: '', publishedAt: '2026-12-15T09:00:00.000Z', landing: 42 },
        ],
      })
    })

    const head = await fetchTeamHead(ID, 'a-token')
    expect(head.ok && head.value.landing).toEqual(landing)

    const versions = await fetchTeamVersions(ID, 'a-token')
    expect(versions.ok && versions.value[0]).not.toHaveProperty('landing')
    expect(versions.ok && versions.value[1]?.landing).toEqual(landing)

    const one = await fetchTeamVersion(ID, 2, 'a-token')
    expect(one.ok && one.value.landing).toEqual(landing)

    const watching = await listWatching('a-token')
    expect(watching.ok && watching.value[0]?.landing).toEqual(landing)
    expect(watching.ok && watching.value[1]).not.toHaveProperty('landing')
  })
})

describe('telling a channel', () => {
  const url = 'https://hooks.slack.com/services/ABCD/wxyz'

  it('adds a hook with a put of the url, and learns only its host and last four', async () => {
    const asked = line(() => json(201, { n: 1, host: 'hooks.slack.com', last4: 'wxyz' }))

    expect(await addTeamHook(ID, url, 'a-token')).toEqual({ ok: true, value: { n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false } })
    const request = asked[0]!
    expect(request.method).toBe('PUT')
    expect(request.url).toBe(`${SERVICE}/s/${ID}/hooks`)
    expect(request.headers.get('Authorization')).toBe('Bearer a-token')
    expect(request.headers.get('Content-Type')).toBe('application/json')
    expect(await request.json()).toEqual({ url })
  })

  it('lists the hooks, without their urls', async () => {
    const asked = line(() => json(200, { hooks: [{ n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 2, disabled: false }] }))

    expect(await listTeamHooks(ID, 'a-token')).toEqual({
      ok: true,
      value: [{ n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 2, disabled: false }],
    })
    expect(asked.map((request) => [request.method, request.url])).toEqual([['GET', `${SERVICE}/s/${ID}/hooks`]])
  })

  it('takes a hook away with a delete, and sends a test with a post', async () => {
    const asked = line((request) => (request.method === 'POST' ? json(200, { sent: true }) : new Response(null, { status: 204 })))

    expect(await removeTeamHook(ID, 1, 'a-token')).toEqual({ ok: true, value: undefined })
    expect(await testTeamHook(ID, 1, 'a-token')).toEqual({ ok: true, value: undefined })
    expect(asked.map((request) => [request.method, request.url, request.headers.get('Authorization')])).toEqual([
      ['DELETE', `${SERVICE}/s/${ID}/hooks/1`, 'Bearer a-token'],
      ['POST', `${SERVICE}/s/${ID}/hooks/1`, 'Bearer a-token'],
    ])
  })

  it("gives the service's reason where three is too many or the channel would not take it", async () => {
    line((request) => (request.method === 'PUT' ? json(400, { error: 'hooks' }) : json(502, { error: 'hook' })))

    expect(await addTeamHook(ID, url, 'a-token')).toEqual({ ok: false, reason: 'hooks' })
    expect(await testTeamHook(ID, 1, 'a-token')).toEqual({ ok: false, reason: 'hook' })
  })
})

describe('what is said when nothing came of it', () => {
  const every: Refusal[] = ['name', 'word', 'origin', 'proof', 'setup', 'size', 'often', 'none', 'empty', 'shape', 'team', 'version', 'hook', 'hooks', 'unknown', 'no-answer', 'bad-answer']

  it('is a sentence for every reason the service has, whoever was asking for what', () => {
    for (const reason of every) {
      for (const about of ['link', 'open', 'stop', 'publish'] as const) {
        const said = shareRefusalReason(reason, about)
        expect(said.length, `${reason}, ${about}`).toBeGreaterThan(20)
        expect(said.endsWith('.'), said).toBe(true)
      }
    }
  })

  it('names the reason where there is one to name', () => {
    expect(shareRefusalReason('none', 'open')).toBe('This link opens nothing. The share may have run out, or been stopped.')
    expect(shareRefusalReason('size', 'link')).toBe('This diagram is larger than a link can hold. Download it and send the file instead.')
    expect(shareRefusalReason('proof', 'link')).toBe('The check that a person asked did not hold. Try once more.')
    expect(shareRefusalReason('shape', 'link')).toBe('What was sent was not a sealed diagram. Nothing was kept.')
    expect(shareRefusalReason('no-answer', 'link')).toBe('The share service did not answer. Nothing was sent.')
    expect(shareRefusalReason('no-answer', 'stop')).toBe('The share service did not answer. The link may still work.')
    expect(shareRefusalReason('no-answer', 'open')).toBe('The share service did not answer. Try the link again in a moment.')
    expect(shareRefusalReason('version', 'publish')).toBe('Someone published a newer version just now. Reload the latest, then publish again.')
    expect(shareRefusalReason('hook', 'publish')).toBe('The channel did not take the message. Check the webhook URL, or make a new one.')
    expect(shareRefusalReason('hooks', 'publish')).toBe('A link can have at most three channels.')
  })
})

describe('Safari compatibility in share requests', () => {
  it('sets a timeout signal even where AbortSignal.timeout is absent (Safari before 17.4)', async () => {
    const savedTimeout = AbortSignal.timeout
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true })
    try {
      const asked = line(() => json(200, { turnstile: null, maxBytes: 500_000, days: 365 }))

      const reply = await askShareService()

      expect(reply).toEqual({ ok: true, value: { turnstile: null, maxBytes: 500_000, days: 365 } })
      expect(asked[0]?.signal).toBeInstanceOf(AbortSignal)
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', { value: savedTimeout, configurable: true })
    }
  })
})

describe('what is said when a team-only link refuses', () => {
  it('says so in its own words, where the person is looking, and not as a broken answer', () => {
    // The service refuses a team-only link opened from outside its Workspace domain with "team".
    expect(shareRefusalReason('team', 'open')).toContain('team')
    expect(shareRefusalReason('team', 'open')).not.toBe(shareRefusalReason('bad-answer', 'open'))
  })
})
