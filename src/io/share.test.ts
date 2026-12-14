import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { seal } from './shareCrypto.ts'
import { askShareService, endShare, fetchShare, linkTo, newShareId, newShareWord, sendShare, sharedLinkIn, sharingOn, shareFetchIs, shareServiceIs, whyNot } from './share.ts'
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

const sealed = (text = '{}') => seal(new TextEncoder().encode(text))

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

    expect(await sendShare({ id: ID, bytes, word: WORD }, null)).toEqual({ ok: true, value: { expiresAt: '2027-12-12T09:30:00.000Z' } })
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

    await sendShare({ id: ID, bytes, word: WORD }, 'a-proof')

    expect(asked[0]?.headers.get('X-Sruja-Proof')).toBe('a-proof')
  })

  it("gives the service's reason when it keeps nothing", async () => {
    line(() => json(403, { error: 'proof' }))
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null)).toEqual({ ok: false, reason: 'proof' })
  })

  it("gives the service's reason when what was sent was not shaped as a seal", async () => {
    line(() => json(400, { error: 'shape' }))
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null)).toEqual({ ok: false, reason: 'shape' })
  })

  it('says the answer was no good when the service keeps it and says nothing useful', async () => {
    line(() => json(201, { id: ID }))
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null)).toEqual({ ok: false, reason: 'bad-answer' })
  })

  it('says nothing answered when the line goes before the answer', async () => {
    shareFetchIs(async () => {
      throw new TypeError('no line')
    })
    const { bytes } = await sealed()

    expect(await sendShare({ id: ID, bytes, word: WORD }, null)).toEqual({ ok: false, reason: 'no-answer' })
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

describe('what is said when nothing came of it', () => {
  const every: Refusal[] = ['name', 'word', 'origin', 'proof', 'setup', 'size', 'often', 'none', 'empty', 'shape', 'unknown', 'no-answer', 'bad-answer']

  it('is a sentence for every reason the service has, whoever was asking for what', () => {
    for (const reason of every) {
      for (const about of ['link', 'open', 'stop'] as const) {
        const said = whyNot(reason, about)
        expect(said.length, `${reason}, ${about}`).toBeGreaterThan(20)
        expect(said.endsWith('.'), said).toBe(true)
      }
    }
  })

  it('names the reason where there is one to name', () => {
    expect(whyNot('none', 'open')).toBe('This link opens nothing. The share may have run out, or been stopped.')
    expect(whyNot('size', 'link')).toBe('This diagram is larger than a link can hold. Download it and send the file instead.')
    expect(whyNot('proof', 'link')).toBe('The check that a person asked did not hold. Try once more.')
    expect(whyNot('shape', 'link')).toBe('What was sent was not a sealed diagram. Nothing was kept.')
    expect(whyNot('no-answer', 'link')).toBe('The share service did not answer. Nothing was sent.')
    expect(whyNot('no-answer', 'stop')).toBe('The share service did not answer. The link may still work.')
    expect(whyNot('no-answer', 'open')).toBe('The share service did not answer. Try the link again in a moment.')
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
    expect(whyNot('team', 'open')).toContain('team')
    expect(whyNot('team', 'open')).not.toBe(whyNot('bad-answer', 'open'))
  })
})
