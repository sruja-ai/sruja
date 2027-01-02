import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeShareService } from '../../src/testing/shareService.ts'
import { VERSION_HEADER } from '../../src/io/shareProtocol.ts'
import { answer, hookHostOk, hookMessage, noticeLink, signInIsFresh, watchingList } from './service.ts'
import { digest } from './words.ts'
import type { Env } from './service.ts'
import type { Hook, LinkIdentity, ShareRecord, TeamVersion, Watcher } from './records.ts'

/*
 * The service is tried out on a bucket that is a map (testing/shareService.ts), the way a browser tries it: with
 * requests and responses, and nothing else of the platform it runs on.
 */

const WORD = 's'.repeat(43)
const OTHER_WORD = 'o'.repeat(43)
const ID = 'abcdefghijklmnop'
// With the shape of a seal: its way first, then a start and a proof. A seal of thirty bytes is the least there is.
const BYTES = [1, ...Array.from({ length: 29 }, (_, at) => (at * 37) % 256)]
const MOST = 512 * 1024

/** Bytes with the shape of a seal, of any length. */
const aSealOf = (length: number): ArrayBuffer => {
  const bytes = new Uint8Array(length)
  bytes[0] = 1
  return bytes.buffer
}

const DAY = 24 * 60 * 60 * 1000
const MADE = Date.UTC(2026, 11, 12, 9, 30)

/** What the bucket holds, so a test can look into it. */
let store: ReturnType<typeof fakeShareService>['objects']
// The page the app is run from on this machine, where the service is tried without a check. Nothing anywhere else is kept without one.
const env: Env = { SHARES: undefined!, ALLOWED_ORIGINS: 'http://localhost:5173', SHARE_DAYS: '365', clientAddress: () => '' }

/** Settings that say a request came from one address, the way the running platform does. */
const from = (address: string, settings: Env = env): Env => ({ ...settings, clientAddress: () => address })

type Sent = { body?: ArrayBuffer | ReadableStream<Uint8Array>; headers?: Record<string, string> }

async function call(method: string, path = `/s/${ID}`, init: Sent = {}, settings: Env = env): Promise<Response> {
  // What is sent in pieces does not say how much is coming, as a request that streams does not.
  const streamed = init.body instanceof ReadableStream ? { duplex: 'half' as const } : {}
  return answer(new Request(`https://share.example${path}`, { method, ...init, ...streamed }), settings, () => MADE)
}

/** A put of the bytes above, with the word unless the headers give another. */
const put = (init: Sent = {}, settings: Env = env, path = `/s/${ID}`) =>
  call('PUT', path, { body: new Uint8Array(BYTES).buffer, ...init, headers: { 'X-Sruja-Edit': WORD, ...init.headers } }, settings)

/** A page that is not on this machine, with the check that writing from it needs. */
const elsewhere = (pages: string): Env => ({ ...env, ALLOWED_ORIGINS: pages, TURNSTILE_SITE_KEY: '0x4AAA', TURNSTILE_SECRET_KEY: '0x4BBB' })

const read = async (settings: Env = env) => [...new Uint8Array(await (await call('GET', `/s/${ID}`, {}, settings)).arrayBuffer())]

beforeEach(() => {
  const service = fakeShareService()
  store = service.objects
  env.SHARES = service.env.SHARES
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('keeping a share', () => {
  it('keeps what is put, and gives the same bytes back', async () => {
    expect((await put()).status).toBe(201)

    const back = await call('GET')
    expect(back.status).toBe(200)
    expect(back.headers.get('content-type')).toBe('application/octet-stream')
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual(BYTES)
  })

  it('gives nothing that was kept to a later reader', async () => {
    await put()

    expect((await call('GET')).headers.get('cache-control')).toBe('no-store')
  })

  it('says when the link stops working: a year from the day the share was made', async () => {
    const made = await put()

    expect(await made.json()).toEqual({ id: ID, expiresAt: new Date(MADE + 365 * DAY).toISOString() })
  })

  it('keeps as long as was asked, where that is not a year', async () => {
    const settings = { ...env, SHARE_DAYS: '30' }

    expect(await (await put({}, settings)).json()).toMatchObject({ expiresAt: new Date(MADE + 30 * DAY).toISOString() })
    expect(await (await call('GET', '/config', {}, settings)).json()).toMatchObject({ days: 30 })
  })

  it('lets the same word replace a share, and starts its year again', async () => {
    await put()

    // Another seal, so that the one kept is told from the one before it.
    const other = [1, ...Array.from({ length: 29 }, () => 9)]
    const again = await put({ body: new Uint8Array(other).buffer })

    expect(again.status).toBe(200)
    expect(await read()).toEqual(other)
  })

  it('will not keep more than one share may hold, and keeps nothing of it', async () => {
    const made = await put({ body: new ArrayBuffer(MOST + 1) })

    expect(made.status).toBe(413)
    expect(await made.json()).toEqual({ error: 'size' })
    expect(store.size).toBe(0)
  })

  it('keeps a share right up to that size', async () => {
    expect((await put({ body: aSealOf(MOST) })).status).toBe(201)
  })

  it('reads no further than what a share may hold, where the sender does not say how much is coming', async () => {
    const piece = 64 * 1024
    // Forty pieces, two and a half times what a share may hold. Counted as each is taken off the line, and whether the service said to stop.
    let taken = 0
    let stopped = false
    const sent = new ReadableStream<Uint8Array>({
      pull(controller) {
        taken += 1
        if (taken > 40) controller.close()
        else controller.enqueue(new Uint8Array(piece))
      },
      cancel() {
        stopped = true
      },
    })

    const made = await put({ body: sent })

    expect(made.status).toBe(413)
    expect(await made.json()).toEqual({ error: 'size' })
    expect(store.size).toBe(0)
    // Eight pieces fill a share. One more says it is too much, and what comes after is not asked for.
    expect(taken).toBeLessThanOrEqual(10)
    expect(stopped).toBe(true)
  })

  it('refuses at once where the sender says more is coming than a share may hold, and reads none of it', async () => {
    let taken = 0
    // Nothing is taken off the line until it is asked for: a stream otherwise takes one piece as it is made.
    const sent = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          taken += 1
          controller.enqueue(new Uint8Array(64 * 1024))
        },
      },
      { highWaterMark: 0 },
    )

    const made = await put({ body: sent, headers: { 'Content-Length': String(MOST + 1) } })

    expect(made.status).toBe(413)
    expect(taken).toBe(0)
  })

  it('keeps what is sent in pieces, where the sender does not say how much is coming', async () => {
    const piece = 100 * 1024
    const whole = new Uint8Array(MOST).map((_, at) => (at * 7) % 251)
    whole[0] = 1
    const sent = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < MOST; at += piece) controller.enqueue(whole.subarray(at, Math.min(at + piece, MOST)))
        controller.close()
      },
    })

    expect((await put({ body: sent })).status).toBe(201)
    // Compared one byte at a time: half a million numbers that differ would take the test a long time to describe.
    const back = await read()
    expect(back.length).toBe(whole.length)
    expect(back.every((byte, at) => byte === whole[at])).toBe(true)
  })

  it('keeps nothing of a request that streams and sends nothing', async () => {
    const made = await put({ body: new ReadableStream<Uint8Array>({ start(controller) { controller.close() } }) })

    expect(made.status).toBe(400)
    expect(store.size).toBe(0)
  })

  it('will not keep nothing', async () => {
    const made = await put({ body: new ArrayBuffer(0) })

    expect(made.status).toBe(400)
    expect(store.size).toBe(0)
  })

  // So the service is a store of sealed diagrams, and of nothing else: not a place to keep any file at all.
  it('keeps nothing that is not shaped as the app seals a diagram', async () => {
    const page = new TextEncoder().encode(`<!doctype html><title>Kept by someone else</title><p>${'Page kept to show the service would take it. '.repeat(60)}</p>`)
    const made = await put({ body: page.buffer })

    expect(made.status).toBe(400)
    expect(await made.json()).toEqual({ error: 'shape' })
    expect(store.size).toBe(0)

    // A seal's way first, and then too little to hold a start and a proof.
    const cut = await put({ body: new Uint8Array([1, 2, 3]).buffer })

    expect(cut.status).toBe(400)
    expect(await cut.json()).toEqual({ error: 'shape' })
    expect(store.size).toBe(0)
  })

  it('gives what it keeps as bytes to save, and as nothing a browser would show', async () => {
    await put()

    const back = await call('GET')
    expect(back.headers.get('content-type')).toBe('application/octet-stream')
    expect(back.headers.get('content-disposition')).toBe('attachment')
    expect(back.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('gives nothing of what it says to a later reader either', async () => {
    const made = await put({ body: new ArrayBuffer(MOST + 1) })

    expect(made.headers.get('cache-control')).toBe('no-store')
    expect(made.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('the word that lets a share be changed', () => {
  it('is asked for, and nothing is kept without it', async () => {
    const made = await call('PUT', `/s/${ID}`, { body: new Uint8Array(BYTES).buffer })

    expect(made.status).toBe(400)
    expect(await made.json()).toEqual({ error: 'word' })
    expect(store.size).toBe(0)
  })

  it('is not kept where anyone could read it', async () => {
    await put()

    expect(JSON.stringify([...store.values()])).not.toContain(WORD)
    expect(store.get(ID)?.customMetadata.edit).toMatch(/^[0-9a-f]{64}$/)
  })

  it('will not let another word replace a share', async () => {
    await put()

    const made = await put({ body: new ArrayBuffer(3), headers: { 'X-Sruja-Edit': OTHER_WORD } })

    expect(made.status).toBe(403)
    expect(await made.json()).toEqual({ error: 'word' })
    expect(await read()).toEqual(BYTES)
  })

  it('takes a share away, and only with it', async () => {
    await put()

    expect((await call('DELETE', `/s/${ID}`, { headers: { 'X-Sruja-Edit': OTHER_WORD } })).status).toBe(403)
    expect((await call('DELETE', `/s/${ID}`, { headers: { 'X-Sruja-Edit': WORD } })).status).toBe(204)
    expect((await call('GET')).status).toBe(404)
    // Gone is gone: there is nothing left to take away.
    expect((await call('DELETE', `/s/${ID}`, { headers: { 'X-Sruja-Edit': WORD } })).status).toBe(404)
  })
})

describe('a share that is not there', () => {
  it('is said of a name nothing was kept under', async () => {
    const back = await call('GET')

    expect(back.status).toBe(404)
    expect(await back.json()).toEqual({ error: 'none' })
  })

  it('is said of one whose time ran out, which is then taken away', async () => {
    await put()

    const late = await answer(new Request(`https://share.example/s/${ID}`), env, () => MADE + 365 * DAY + 1)

    expect(late.status).toBe(404)
    expect(store.size).toBe(0)
  })

  it('is not said one moment before its time is up', async () => {
    await put()

    expect((await answer(new Request(`https://share.example/s/${ID}`), env, () => MADE + 365 * DAY)).status).toBe(200)
  })
})

describe('the name of a share', () => {
  it('is sixteen characters a link can carry, and nothing else', async () => {
    for (const name of ['short', 'abcdefghijklmnopq', 'abcd+efghijklmnop', 'abcd.efghijklmnop', 'abcdefghijklmnop=']) {
      const made = await put({}, env, `/s/${name}`)
      expect(made.status, JSON.stringify(name)).toBe(400)
    }
    expect(store.size).toBe(0)
  })

  it('takes either case, and the underline and the dash', async () => {
    for (const name of ['ABCDEFGHIJKLMNOP', 'abcd_efgh-ijklmn']) {
      expect((await put({}, env, `/s/${name}`)).status, name).toBe(201)
    }
  })
})

describe('who may use the service', () => {
  it('lets the pages that were named read and write, and tells their browser so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true }))))
    const settings = elsewhere('https://sruja.ai')
    const origin = { Origin: 'https://sruja.ai' }
    expect((await call('GET', `/s/${ID}`, { headers: origin }, settings)).headers.get('access-control-allow-origin')).toBe('https://sruja.ai')

    expect((await put({ headers: { ...origin, 'X-Sruja-Proof': 'a-proof' } }, settings)).status).toBe(201)
  })

  it('has several pages that can be named', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true }))))
    const settings = elsewhere('https://sruja.ai, https://sruja-ai.github.io')

    expect((await put({ headers: { Origin: 'https://sruja-ai.github.io', 'X-Sruja-Proof': 'a-proof' } }, settings)).status).toBe(201)
    expect((await call('GET', `/s/${ID}`, { headers: { Origin: 'https://sruja-ai.github.io' } }, settings)).headers.get('access-control-allow-origin')).toBe(
      'https://sruja-ai.github.io',
    )
    expect((await put({ headers: { Origin: 'https://sruja.ai', 'X-Sruja-Proof': 'a-proof' } }, settings)).status).toBe(200)
  })

  it('will not be written to from a page that was not named', async () => {
    const made = await put({ headers: { Origin: 'https://somewhere-else.example' } })

    expect(made.status).toBe(403)
    expect(await made.json()).toEqual({ error: 'origin' })
    expect(store.size).toBe(0)
  })

  it('answers a page that was not named without saying its browser may read it', async () => {
    const back = await call('GET', `/s/${ID}`, { headers: { Origin: 'https://somewhere-else.example' } })

    expect(back.status).toBe(404)
    expect(back.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('takes a share away only from a page that was named', async () => {
    await put()

    expect((await call('DELETE', `/s/${ID}`, { headers: { 'X-Sruja-Edit': WORD, Origin: 'https://somewhere-else.example' } })).status).toBe(403)
  })

  it('answers what a browser asks before it sends a put or a take-away', async () => {
    const asked = await call('OPTIONS', `/s/${ID}`, {
      headers: { Origin: 'https://sruja.ai', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type, x-sruja-edit, x-sruja-proof' },
    }, { ...env, ALLOWED_ORIGINS: 'https://sruja.ai' })

    expect(asked.status).toBe(204)
    expect(Object.fromEntries([...asked.headers].filter(([name]) => name.startsWith('access-control-')))).toEqual({
      'access-control-allow-origin': 'https://sruja.ai',
      'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization, X-Sruja-Edit, X-Sruja-Proof, If-Match',
      'access-control-max-age': '86400',
    })
    // The preflight for "Send a test" — a POST to a hook — is answered too, or the browser stops the ask before it starts.
    expect(asked.headers.get('access-control-allow-methods')).toContain('POST')
  })

  it('takes from nowhere in particular, as someone at a terminal does', async () => {
    expect((await put()).status).toBe(201)
    expect((await call('GET')).status).toBe(200)
  })
})

describe('checking that a person asked', () => {
  const checked = (): Env => ({ ...env, TURNSTILE_SITE_KEY: '0x4AAA', TURNSTILE_SECRET_KEY: '0x4BBB' })

  it('asks for proof where a check is set up, and keeps nothing without it', async () => {
    const made = await put({}, from('203.0.113.7', checked()))

    expect(made.status).toBe(403)
    expect(await made.json()).toEqual({ error: 'proof' })
    expect(store.size).toBe(0)
  })

  it('hands the proof and the address it came from to the check, and keeps the share when it holds', async () => {
    const asked = vi.fn(async () => new Response(JSON.stringify({ success: true })))
    vi.stubGlobal('fetch', asked)

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, from('203.0.113.7', checked()))

    expect(made.status).toBe(201)
    expect(asked).toHaveBeenCalledOnce()
    const [address, sent] = asked.mock.calls[0] as unknown as [string, RequestInit]
    expect(address).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify')
    expect(sent.method).toBe('POST')
    expect((sent.body as FormData).get('secret')).toBe('0x4BBB')
    expect((sent.body as FormData).get('response')).toBe('a-proof')
    expect((sent.body as FormData).get('remoteip')).toBe('203.0.113.7')
  })

  it('asks the word before it asks the check, so a word that is not the share\u2019s costs no question to the check', async () => {
    const asked = vi.fn(async () => new Response(JSON.stringify({ success: true })))
    vi.stubGlobal('fetch', asked)
    await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, checked())

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof', 'X-Sruja-Edit': OTHER_WORD } }, checked())

    expect(made.status).toBe(403)
    expect(await made.json()).toEqual({ error: 'word' })
    expect(asked).toHaveBeenCalledOnce()
    expect(store.size).toBe(1)
  })

  it('keeps nothing when the check does not hold', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }))))

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, checked())

    expect(made.status).toBe(403)
    expect(store.size).toBe(0)
  })

  it('keeps nothing when the check itself cannot be asked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no line') }))

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, checked())

    expect(made.status).not.toBe(201)
    expect(store.size).toBe(0)
  })

  it('gives the check five seconds to answer, and keeps nothing when it does not', async () => {
    const stop = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      setTimeout(() => stop.abort(new Error('The check took too long')), 0)
      return stop.signal
    })
    const asked = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('stopped')))
    }))
    vi.stubGlobal('fetch', asked)
    try {
      const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, checked())

      expect(timeout).toHaveBeenCalledWith(5000)
      expect((asked.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBe(stop.signal)
      expect(made.status).toBe(403)
      expect(await made.json()).toEqual({ error: 'proof' })
      expect(store.size).toBe(0)
    } finally {
      timeout.mockRestore()
    }
  })

  it('refuses the proof when the check names another host than the one required', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'elsewhere.example' }))))

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, from('203.0.113.7', { ...checked(), TURNSTILE_HOSTNAME: 'sruja.ai' }))

    expect(made.status).toBe(403)
    expect(await made.json()).toEqual({ error: 'proof' })
    expect(store.size).toBe(0)
  })

  it('keeps the share when the check names the host that is required', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'sruja.ai' }))))

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, from('203.0.113.7', { ...checked(), TURNSTILE_HOSTNAME: 'sruja.ai' }))

    expect(made.status).toBe(201)
    expect(store.size).toBe(1)
  })

  it('compares the required host without regard to case or surrounding space', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'sruja.ai' }))))

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, from('203.0.113.7', { ...checked(), TURNSTILE_HOSTNAME: ' SRUJA.AI ' }))

    expect(made.status).toBe(201)
    expect(store.size).toBe(1)
  })

  it('does not ask which host the check names where no host is required', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'elsewhere.example' }))))

    const made = await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, from('203.0.113.7', checked()))

    expect(made.status).toBe(201)
    expect(store.size).toBe(1)
  })

  it('takes a share away on the word alone, where a check is set up', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true }))))
    await put({ headers: { 'X-Sruja-Proof': 'a-proof' } }, checked())

    expect((await call('DELETE', `/s/${ID}`, { headers: { 'X-Sruja-Edit': WORD } })).status).toBe(204)
  })

  it('says it is not whole when only half a check is set up, rather than keep with none', async () => {
    const made = await put({}, { ...env, TURNSTILE_SITE_KEY: '0x4AAA' })

    expect(made.status).toBe(503)
    expect(await made.json()).toEqual({ error: 'setup' })
    expect(store.size).toBe(0)
  })

  // With no check, a script can keep what it likes. That is no matter on this machine, where the service is tried, and nowhere else.
  it('keeps nothing where no check is set up and a page that is not on this machine may write to it', async () => {
    const made = await put({}, { ...env, ALLOWED_ORIGINS: 'https://sruja.ai' })

    expect(made.status).toBe(503)
    expect(await made.json()).toEqual({ error: 'setup' })
    expect(store.size).toBe(0)
  })

  it('keeps nothing where no check is set up and one of the pages that may write is not on this machine', async () => {
    const made = await put({}, { ...env, ALLOWED_ORIGINS: 'http://localhost:5173, https://sruja.ai' })

    expect(made.status).toBe(503)
    expect(store.size).toBe(0)
  })

  it('keeps nothing where no check is set up and no page may write', async () => {
    const made = await put({}, { ...env, ALLOWED_ORIGINS: '' })

    expect(made.status).toBe(503)
    expect(store.size).toBe(0)
  })

  it('keeps, where no check is set up, for the pages on this machine alone', async () => {
    // The pages that may write, and one of them writing.
    const pages = [
      ['http://localhost:5173', 'http://localhost:5173'],
      ['http://127.0.0.1:5173', 'http://127.0.0.1:5173'],
      ['http://[::1]:5173', 'http://[::1]:5173'],
      ['http://localhost:5173, http://127.0.0.1:5173', 'http://127.0.0.1:5173'],
    ] as const
    for (const [named, origin] of pages) {
      expect((await put({ headers: { Origin: origin } }, { ...env, ALLOWED_ORIGINS: named })).status, named).toBe(201)
      store.clear()
    }
  })
})

describe('how often a share may be made', () => {
  it('is limited from one address', async () => {
    const limit = vi.fn(async () => ({ success: false }))

    const made = await put({}, from('203.0.113.7', { ...env, UPLOADS: { limit } }))

    expect(made.status).toBe(429)
    expect(await made.json()).toEqual({ error: 'often' })
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.7' })
    expect(store.size).toBe(0)
  })

  it('counts one stretch of the newer addresses as one address, however it is written', async () => {
    const keys: string[] = []
    const limit = vi.fn(async ({ key }: { key: string }) => {
      keys.push(key)
      return { success: true }
    })
    const settings = { ...env, UPLOADS: { limit } }
    // Four addresses of one stretch of the newer addresses, which is one connection's worth, written three ways, and one of the next.
    for (const [name, address] of [
      ['a', '2001:db8:0:0:1111:2222:3333:4444'],
      ['b', '2001:db8::5555:6666:7777:8888'],
      ['c', '2001:db8::5'],
      ['d', '2001:DB8:0:0:FFFF::1'],
      ['e', '2001:db8:1:3::1'],
    ] as const) {
      await put({}, from(address, settings), `/s/${name.repeat(16)}`)
    }

    expect(keys).toEqual(['2001:db8:0:0', '2001:db8:0:0', '2001:db8:0:0', '2001:db8:0:0', '2001:db8:1:3'])
  })

  it('is not thrown off by an address that is not one', async () => {
    const limit = vi.fn(async () => ({ success: true }))
    const made = await put({}, from(':::', { ...env, UPLOADS: { limit } }))

    expect(made.status).toBe(201)
  })

  it('does not limit reading and taking away', async () => {
    const limit = vi.fn(async () => ({ success: false }))
    const settings = { ...env, UPLOADS: { limit } }
    await put()
    limit.mockClear()

    expect((await call('GET', `/s/${ID}`, {}, settings)).status).toBe(200)
    expect((await call('DELETE', `/s/${ID}`, { headers: { 'X-Sruja-Edit': WORD } }, settings)).status).toBe(204)
    expect(limit).not.toHaveBeenCalled()
  })
})

describe('what the service says of itself', () => {
  it('tells a page whether it asks for proof, and what it allows', async () => {
    const back = await call('GET', '/config', { headers: { Origin: 'https://sruja.ai' } }, elsewhere('https://sruja.ai'))

    expect(await back.json()).toEqual({ turnstile: '0x4AAA', maxBytes: MOST, days: 365, personalTeams: true })
    expect(back.headers.get('access-control-allow-origin')).toBe('https://sruja.ai')
  })

  it('says no proof is asked where no check is set up', async () => {
    expect(await (await call('GET', '/config')).json()).toEqual({ turnstile: null, maxBytes: MOST, days: 365, personalTeams: true })
  })

  it('answers nothing at an address it does not know', async () => {
    for (const path of ['/', '/s', '/s/', `/s/${ID}/more`, '/config/']) {
      expect((await call('GET', path)).status, path).toBe(404)
    }
  })
})

describe('a signed-in owner', () => {
  const who = { uid: 'user-1', hd: 'example.com', authTime: Math.floor(MADE / 1000), signInProvider: 'google.com' as const }
  const signed = (over: Partial<typeof who> = {}): Env => ({
    ...env,
    verifyFirebase: async () => ({ ...who, ...over }),
  })

  it('is asked who they are, and a token that will not verify is a refusal', async () => {
    const bad: Env = { ...env, verifyFirebase: async () => null }
    const made = await call('PUT', `/s/${ID}`, { body: new Uint8Array(BYTES).buffer, headers: { Authorization: 'Bearer nope' } }, bad)

    expect(made.status).toBe(401)
    expect(await made.json()).toEqual({ error: 'word' })
  })

  it('can make a share without the word and without the check', async () => {
    const settings: Env = {
      ...signed(),
      TURNSTILE_SITE_KEY: '0x4AAA',
      TURNSTILE_SECRET_KEY: '0x4BBB',
      ALLOWED_ORIGINS: 'https://sruja.ai',
    }
    const made = await put({ headers: { Authorization: 'Bearer firebase', Origin: 'https://sruja.ai' } }, settings)

    expect(made.status).toBe(201)
    expect(store.get(ID)?.customMetadata.owner).toBe('user-1')
  })

  it('still enforces the address limit after a signed-in upload passes the user limit', async () => {
    const keys: string[] = []
    const settings = from('203.0.113.7', {
      ...signed(),
      TURNSTILE_SITE_KEY: '0x4AAA',
      TURNSTILE_SECRET_KEY: '0x4BBB',
      UPLOADS: { limit: async ({ key }) => {
        keys.push(key)
        return { success: key !== '203.0.113.7' }
      } },
    })

    const response = await put({ headers: { Authorization: 'Bearer firebase' } }, settings)

    expect(keys).toEqual(['uid:user-1', '203.0.113.7'])
    expect(response.status).toBe(429)
    expect(store.size).toBe(0)
  })

  it('can replace and stop a share they own without the word', async () => {
    const settings = signed()
    await put({ headers: { Authorization: 'Bearer firebase' } }, settings)

    expect((await put({ headers: { Authorization: 'Bearer firebase' }, body: aSealOf(40) }, settings)).status).toBe(200)
    expect((await call('DELETE', `/s/${ID}`, { headers: { Authorization: 'Bearer firebase' } }, settings)).status).toBe(204)
  })

  it('cannot stop a share someone else made', async () => {
    await put()
    const settings = signed({ uid: 'someone-else' })

    expect((await call('DELETE', `/s/${ID}`, { headers: { Authorization: 'Bearer firebase' } }, settings)).status).toBe(403)
  })

  it('keeps the owner when the word alone replaces the share', async () => {
    const settings = signed()
    await put({ headers: { Authorization: 'Bearer firebase' } }, settings)

    // The usual app path: only the word, no Firebase. The link must stay in My links.
    expect((await put({}, env)).status).toBe(200)
    expect(store.get(ID)?.customMetadata.owner).toBe('user-1')
    expect(store.get(ID)?.customMetadata.edit).toMatch(/^[0-9a-f]{64}$/)
  })

  it('keeps the word when the owner replaces without it', async () => {
    const settings = signed()
    await put({ headers: { Authorization: 'Bearer firebase' } }, settings)
    const edit = store.get(ID)?.customMetadata.edit

    expect((await put({ headers: { Authorization: 'Bearer firebase' }, body: aSealOf(50) }, settings)).status).toBe(200)
    expect(store.get(ID)?.customMetadata.edit).toBe(edit)
  })

  it('does not let another signed-in user take the ownership away', async () => {
    await put({ headers: { Authorization: 'Bearer firebase' } }, signed())
    const other = signed({ uid: 'user-2' })

    // The word still replaces the share (as it always could), but the owner stays who made it.
    const withWord = await put({ headers: { Authorization: 'Bearer firebase' }, body: aSealOf(50) }, other)
    expect(withWord.status).toBe(200)
    expect(store.get(ID)?.customMetadata.owner).toBe('user-1')

    // Without the word, only the owner may change it.
    const noWord = await call(
      'PUT',
      `/s/${ID}`,
      { body: aSealOf(50), headers: { Authorization: 'Bearer firebase' } },
      other,
    )
    expect(noWord.status).toBe(403)
    expect(store.get(ID)?.customMetadata.owner).toBe('user-1')
  })

  it('takes only Google sign-in as an owner, not another provider', async () => {
    const settings: Env = {
      ...env,
      verifyFirebase: async () => ({ uid: 'user-1', signInProvider: 'password' }),
    }
    const made = await put({ headers: { Authorization: 'Bearer firebase' } }, settings)

    expect(made.status).toBe(401)
    expect(store.size).toBe(0)
  })
})

describe('how fresh a team sign-in must be', () => {
  it('allows a sign-in within seven days and refuses an older one', async () => {
    const now = MADE
    expect(signInIsFresh({ uid: 'u', authTime: Math.floor((now - 6 * 24 * 60 * 60 * 1000) / 1000) }, now)).toBe(true)
    expect(signInIsFresh({ uid: 'u', authTime: Math.floor((now - 8 * 24 * 60 * 60 * 1000) / 1000) }, now)).toBe(false)
    expect(signInIsFresh({ uid: 'u' }, now)).toBe(false)
  })
})


describe('the way the server is built', () => {
  it('refuses an Authorization when verifyFirebase is not wired, and takes it when it is', async () => {
    // This is the gap the production main.ts had: without verifyFirebase on Env, every signed-in request is refused.
    const without: Env = { ...env, clientAddress: () => '203.0.113.7' }
    const made = await put({ headers: { Authorization: 'Bearer firebase' } }, without)
    expect(made.status).toBe(401)

    const wired: Env = { ...without, verifyFirebase: async () => ({ uid: 'user-1', signInProvider: 'google.com', authTime: Math.floor(MADE / 1000) }) }
    expect((await put({ headers: { Authorization: 'Bearer firebase' } }, wired)).status).toBe(201)
    expect(store.get(ID)?.customMetadata.owner).toBe('user-1')
  })
})

describe('a team link', () => {
  const made = MADE
  const who = {
    uid: 'user-1',
    hd: 'example.com',
    authTime: Math.floor(made / 1000),
    signInProvider: 'google.com' as const,
    email: 'maker@example.com',
  }
  const records = new Map<string, ShareRecord>()
  const versionDocs = new Map<string, TeamVersion[]>()
  const watcherDocs = new Map<string, Watcher>()
  const hookDocs = new Map<string, Hook>()
  const store = {
    async get(id: string) {
      return records.get(id) ?? null
    },
    async put(id: string, record: Omit<ShareRecord, 'id'>) {
      records.set(id, { id, ...record })
    },
    async delete(id: string) {
      records.delete(id)
    },
    async listFor(ownerUid: string) {
      return [...records.values()].filter((one) => one.ownerUid === ownerUid)
    },
    async versions(id: string, _link?: Pick<LinkIdentity, 'createdAt'>) {
      return [...(versionDocs.get(id) ?? [])].sort((a, b) => a.n - b.n)
    },
    // The same check the real store makes inside its transaction: the publish lands only where the link still
    // stands on `previousN`, and takes the one version below the keep line with it.
    async publishVersion(id: string, record: Omit<ShareRecord, 'id'> & { publishedBy?: string }, previousN: number | null, keep: number, baseline?: TeamVersion) {
      const kept = records.get(id)
      if (previousN === null ? kept !== undefined : (kept?.version ?? 1) !== previousN) return 'stale' as const
      records.set(id, { id, ...record })
      const keptVersions = [
        ...(baseline === undefined ? [] : [baseline]),
        ...(versionDocs.get(id) ?? []).filter((one) => one.n !== record.version),
        {
          n: record.version ?? 1,
          diagramJson: record.diagramJson ?? '',
          note: record.note ?? '',
          summary: record.summary ?? '',
          publishedAt: record.publishedAt ?? record.updatedAt,
          publishedBy: record.publishedBy ?? '',
          expiresAt: record.expiresAt,
          ...(record.landing !== undefined ? { landing: record.landing } : {}),
        },
      ].sort((a, b) => a.n - b.n)
      versionDocs.set(id, previousN !== null && previousN >= keep ? keptVersions.filter((one) => one.n !== previousN + 1 - keep) : keptVersions)
      return 'ok' as const
    },
    async feedback() {
      return false as const
    },
    async review() {
      return false as const
    },
    async noticesFor() {
      return []
    },
    async markNoticesRead() {},
    async reviewsWaitingFor() {
      return []
    },
    async changeAccess() {
      return 'gone' as const
    },
    async cancelFirstPublish() {
      return 'not-made' as const
    },
    async deleteTeam(id: string, _link: LinkIdentity) {
      versionDocs.delete(id)
      for (const key of [...hookDocs.keys()]) {
        if (key.startsWith(`${id}/`)) hookDocs.delete(key)
      }
      records.delete(id)
      return 'ok' as const
    },
    async watchers(id: string) {
      return [...watcherDocs.entries()].filter(([key]) => key.startsWith(`${id}/`)).map(([, one]) => ({ ...one }))
    },
    async watch(id: string, _link: LinkIdentity, watcher: Watcher) {
      const key = `${id}/${watcher.uid}`
      const kept = watcherDocs.get(key)
      watcherDocs.set(key, { ...watcher, since: kept?.since ?? watcher.since })
      return true
    },
    async unwatch(id: string, uid: string) {
      watcherDocs.delete(`${id}/${uid}`)
      return true
    },
    async setLastSeen(id: string, uid: string, version: number) {
      const kept = watcherDocs.get(`${id}/${uid}`)
      if (kept) watcherDocs.set(`${id}/${uid}`, { ...kept, lastSeenVersion: version })
      return true
    },
    async list() {
      return 'gone' as const
    },
    unlist: async () => 'ok' as const,
    async dependantsOf() {
      return []
    },
    async listedIn() {
      return []
    },
    async watchingFor(uid: string) {
      return [...watcherDocs.entries()]
        .filter(([, one]) => one.uid === uid)
        .map(([key, one]) => ({ id: key.split('/')[0]!, watcher: { ...one } }))
    },
    async hooks(id: string, _link?: Pick<LinkIdentity, 'createdAt'>) {
      return [...hookDocs.entries()]
        .filter(([key]) => key.startsWith(`${id}/`))
        .map(([, one]) => ({ ...one }))
        .sort((a, b) => a.n - b.n)
    },
    async putHook(id: string, _link: LinkIdentity, hook: Hook) {
      hookDocs.set(`${id}/${hook.n}`, { ...hook })
      return 'ok' as const
    },
    async deleteHook(id: string, _link: LinkIdentity, n: number) {
      hookDocs.delete(`${id}/${n}`)
      return 'ok' as const
    },
    // The same one-read-and-write the real store makes: a doc that is gone stays gone, whatever was about to be written.
    async adjustIfKept(at: { name: string; sub: string; doc: string }, apply: (data: Record<string, unknown>) => Record<string, unknown>) {
      const key = `${at.name}/${at.doc}`
      if (at.sub === 'watchers') {
        const kept = watcherDocs.get(key)
        if (!kept) return false
        watcherDocs.set(key, apply({ ...kept }) as Watcher)
        return true
      }
      const kept = hookDocs.get(key)
      if (!kept) return false
      hookDocs.set(key, apply({ ...kept }) as Hook)
      return true
    },
    // No Slack here: every ask is refused the way a link without one is.
    async pendingSlackConnect() {
      return null
    },
    async beginSlackConnect() {
      return 'gone' as const
    },
    async claimSlackPending() {
      return 'gone' as const
    },
    async clearSlackPending() {},
    async finishSlackConnect() {
      return 'gone' as const
    },
    async clearSlack() {
      return 'gone' as const
    },
    async claimSlackNotice() {
      return false as const
    },
    async recheckSlackNotice() {
      return false as const
    },
    async settleSlackNotice() {},
    async revokeSlack() {},
    async pendingTeamsCallback() { return null },
    async beginTeamsConnect() { return 'gone' as const },
    async claimTeamsPending() { return 'gone' as const },
    async clearTeamsPending() {},
    async finishTeamsConnect() { return 'gone' as const },
    async disconnectTeams() { return 'gone' as const },
    async beginTeamsBind() { return 'gone' as const },
    async claimTeamsBindPending() { return 'gone' as const },
    async clearTeamsBindPending() {},
    async finishTeamsBind() { return 'refused' as const },
    async clearTeamsBinding() { return 'gone' as const },
    async teamsBindingFor() { return null },
    async teamsNotifyContext() { return false as const },
    teamsDeliveryDeps() {
      return {
        claimStore: { claim: async () => ({ ok: false as const, reason: 'review-not-live' as const }), settle: async () => ({ ok: false as const, reason: 'not-found' as const }) },
        preSendGuard: { verifyStillAuthorized: async () => ({ ok: false as const, reason: 'authorization-revoked' as const }) },
        lifecycle: { markRevoked: async () => {} },
      }
    },
  }
  // What the channels were told: one row per post, in the order they were asked for. Cleared at the start of a test
  // that reads it, since ids are one test's alone but this list is the block's.
  const told: { url: string; text: string }[] = []
  const clearTold = () => {
    told.length = 0
  }
  // A publish tells its channels after the reply is built, as a promise nothing waits for. The fake store answers in
  // microtasks alone, so one tick of the clock says every tell has landed.
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
  const as = (over: Partial<typeof who> = {}, post: (url: string, text: string) => Promise<boolean> = async () => true): Env => ({
    ...env,
    RECORDS: store as never,
    verifyFirebase: async () => ({ ...who, ...over }),
    ALLOWED_ORIGINS: 'https://sruja.ai',
    TURNSTILE_SITE_KEY: '0x4AAA',
    TURNSTILE_SECRET_KEY: '0x4BBB',
    APP_ORIGIN: 'https://sruja.ai',
    NOTIFY: {
      post: async (url: string, text: string) => {
        told.push({ url, text })
        return post(url, text)
      },
    },
  })
  const teamPut = (body: unknown, settings: Env, method: 'PUT' | 'GET' | 'DELETE' | 'POST' = 'PUT', id = ID, headers: Record<string, string> = {}) =>
    answer(
      new Request(`https://share.example/s/${id}`, {
        method,
        headers: { Authorization: 'Bearer firebase', 'Content-Type': 'application/json', Origin: 'https://sruja.ai', ...headers },
        body: method === 'PUT' ? JSON.stringify(body) : undefined,
      }),
      settings,
      () => made,
    )

  it('is made by a signed-in Workspace user and given a year or chosen life', async () => {
    const id = 'teamcreate000001'
    const back = await teamPut({ title: 'Checkout', diagram: { blocks: [] }, days: 90 }, as(), 'PUT', id)

    expect(back.status).toBe(201)
    expect(await back.json()).toMatchObject({ id, mode: 'team', expiresAt: new Date(made + 90 * DAY).toISOString() })
    expect(records.get(id)?.teamDomain).toBe('example.com')
    expect(JSON.parse(records.get(id)!.diagramJson!)).toEqual({ blocks: [] })
  })

  it('is refused for a personal account, with the word team', async () => {
    const back = await teamPut({ diagram: {} }, as({ hd: undefined }), 'PUT', 'teampersonal0001')

    expect(back.status).toBe(403)
    expect(await back.json()).toEqual({ error: 'team' })
  })

  it('is opened only in the maker’s own Workspace, with a fresh sign-in', async () => {
    const id = 'teamopen00000001'
    await teamPut({ title: 'Checkout', diagram: { name: 'x' } }, as(), 'PUT', id)

    const mine = await teamPut(null, as(), 'GET', id)
    expect(mine.status).toBe(200)
    expect(await mine.json()).toMatchObject({ diagram: { name: 'x' }, mode: 'team' })

    const other = await teamPut(null, as({ hd: 'other.example' }), 'GET', id)
    expect(other.status).toBe(403)
    expect(await other.json()).toEqual({ error: 'team' })

    const stale = await teamPut(null, as({ authTime: Math.floor((made - 8 * DAY) / 1000) }), 'GET', id)
    expect(stale.status).toBe(401)
    expect(await stale.json()).toEqual({ error: 'word' })

    const none = await teamPut(null, as(), 'DELETE', id)
    expect(none.status).toBe(204)
    expect(records.has(id)).toBe(false)
  })

  it('is gone when its time is up, even if TTL has not run', async () => {
    const id = 'teamgone00000001'
    await teamPut({ title: 'Old', diagram: {} }, as(), 'PUT', id)
    records.set(id, { ...records.get(id)!, expiresAt: new Date(MADE - 1000) })

    const back = await teamPut(null, as(), 'GET', id)
    expect(back.status).toBe(404)
    expect(await back.json()).toEqual({ error: 'none' })
  })

  it('will not hold more than one share may hold of diagram', async () => {
    const big = 'x'.repeat(512 * 1024)
    const back = await teamPut({ title: 'Big', diagram: { big } }, as(), 'PUT', 'teambig000000001')

    expect(back.status).toBe(413)
  })

  it('is stopped only by its owner', async () => {
    const id = 'teamowner0000001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    expect((await teamPut(null, as({ uid: 'user-2' }), 'DELETE', id)).status).toBe(403)
    expect((await teamPut(null, as(), 'DELETE', id)).status).toBe(204)
  })

  it('the first make is version 1 and keeps a version document', async () => {
    const id = 'teamversion00001'
    const diagram = { name: 'Checkout', blocks: [] }
    const back = await teamPut({ title: 'Checkout', diagram, note: '', summary: '' }, as(), 'PUT', id)

    expect(back.status).toBe(201)
    expect(await back.json()).toMatchObject({ id, version: 1 })

    const kept = await store.versions(id)
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ n: 1, diagramJson: JSON.stringify(diagram), publishedBy: 'maker@example.com' })
    expect(kept[0]!.publishedAt).toEqual(new Date(made))
    expect(kept[0]!.expiresAt).toEqual(records.get(id)!.expiresAt)
  })

  it('a publish bumps the version and keeps the note', async () => {
    const id = 'teambump00000001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)

    const note = 'Payments now writes to the outbox'
    const again = await teamPut({ title: 'Checkout', diagram: { blocks: [] }, note }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ version: 2 })
    expect(records.get(id)?.note).toBe(note)
    expect(records.get(id)?.summary).toBe('')
    expect(records.get(id)?.publishedAt).toEqual(new Date(made))
    expect(await store.versions(id)).toHaveLength(2)
  })

  it('a publish with a stale If-Match is refused with 409 version', async () => {
    const id = 'teamstale0000001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut({ title: 'Checkout', diagram: { name: 'second' } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    const stale = await teamPut({ title: 'Checkout', diagram: { name: 'third' } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'version' })
    expect(await store.versions(id)).toHaveLength(2)
    expect(records.get(id)?.diagramJson).toBe(JSON.stringify({ name: 'second' }))
  })

  it('a publish with no If-Match on an existing link is refused', async () => {
    const id = 'teamnomatch00001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)

    const back = await teamPut({ title: 'Checkout', diagram: { name: 'second' } }, as(), 'PUT', id)

    expect(back.status).toBe(409)
    expect(await back.json()).toEqual({ error: 'version' })
  })

  it('an update without a title keeps the one the link carries', async () => {
    const id = 'teamtitlekeep001'
    await teamPut({ title: 'Payments platform', diagram: { blocks: [] }, days: 365 }, as(), 'PUT', id)

    // A reopened sheet can send an empty title, or none at all: the link keeps what it was published under.
    const empty = await teamPut({ title: '', diagram: { blocks: [] } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    expect(empty.status).toBe(200)
    expect(records.get(id)?.title).toBe('Payments platform')
    expect(records.get(id)?.days).toBe(365)

    const missing = await teamPut({ diagram: { blocks: [] } }, as(), 'PUT', id, { [VERSION_HEADER]: '2' })
    expect(missing.status).toBe(200)
    expect(records.get(id)?.title).toBe('Payments platform')
    expect(records.get(id)?.days).toBe(365)
  })

  it('a link made before versions numbers its first update 2 and keeps the old drawing as version 1', async () => {
    const id = 'teamlegacy000001'
    // A team link from before this change: no version on the record, no history under the link.
    records.set(id, {
      id,
      ownerUid: 'user-1',
      mode: 'team',
      teamDomain: 'example.com',
      title: 'Checkout',
      days: 90,
      diagramJson: JSON.stringify({ name: 'first' }),
      createdAt: new Date(made - DAY),
      updatedAt: new Date(made - 60 * 1000),
      expiresAt: new Date(made + 90 * DAY),
    })
    // A teammate who opened the link before it had versions has seen it as version 1 all along.
    watcherDocs.set(`${id}/user-2`, { uid: 'user-2', since: new Date(made - DAY), lastSeenVersion: 1, expiresAt: new Date(made + 90 * DAY) })

    const back = await teamPut({ title: 'Checkout', diagram: { name: 'second' } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    expect(back.status).toBe(200)
    expect(await back.json()).toMatchObject({ version: 2 })
    const kept = await store.versions(id)
    expect(kept.map((one) => one.n)).toEqual([1, 2])
    // The old drawing is the baseline the history starts at, told as it was.
    expect(JSON.parse(kept[0]!.diagramJson)).toEqual({ name: 'first' })
    expect(kept[0]!.publishedAt).toEqual(new Date(made - 60 * 1000))
    expect(kept[0]!.publishedBy).toBe('')
    expect(kept[0]!.expiresAt).toEqual(records.get(id)!.expiresAt)
    // And the update is something new to a watcher who had seen the link as version 1.
    const rows = await watchingList(store, { ...who, uid: 'user-2' }, MADE)
    expect(rows[0]).toMatchObject({ id, latestVersion: 2, lastSeenVersion: 1 })
  })

  it('stopping a team link takes its versions', async () => {
    const id = 'teamstop00000001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    expect((await teamPut(null, as(), 'DELETE', id)).status).toBe(204)
    expect(await store.versions(id)).toEqual([])
  })

  it('a team get answers version, publishedAt and the note beside the diagram', async () => {
    const id = 'teamgetnote00001'
    const note = 'First look at the checkout flow'
    await teamPut({ title: 'Checkout', diagram: { name: 'x' }, note }, as(), 'PUT', id)

    const back = await teamPut(null, as(), 'GET', id)
    expect(back.status).toBe(200)
    expect(await back.json()).toMatchObject({ version: 1, note })
  })

  it('head answers the small answer to the maker\u2019s Workspace', async () => {
    const id = 'teamhead00000001'
    const note = 'Payments now writes to the outbox'
    await teamPut({ title: 'Checkout', diagram: { name: 'x' }, note }, as(), 'PUT', id)

    const back = await teamPut(null, as(), 'GET', `${id}/head`)
    expect(back.status).toBe(200)
    const body = await back.json()
    expect(body).toEqual({ version: 1, publishedAt: new Date(made).toISOString(), note })
    // The head is the small answer a teammate's page asks first: the diagram is not in it.
    expect(body).not.toHaveProperty('diagram')
  })

  it('head is refused to another Workspace, a personal account, and a stale sign-in', async () => {
    const id = 'teamheadref00001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)

    const other = await teamPut(null, as({ hd: 'other.example' }), 'GET', `${id}/head`)
    expect(other.status).toBe(403)
    expect(await other.json()).toEqual({ error: 'team' })

    const personal = await teamPut(null, as({ hd: undefined }), 'GET', `${id}/head`)
    expect(personal.status).toBe(403)
    expect(await personal.json()).toEqual({ error: 'team' })

    const stale = await teamPut(null, as({ authTime: Math.floor((made - 8 * DAY) / 1000) }), 'GET', `${id}/head`)
    expect(stale.status).toBe(401)
    expect(await stale.json()).toEqual({ error: 'word' })
  })

  it('a bare get of head without a token says none', async () => {
    const id = 'teamheadbare0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)

    // No Authorization header: the link must not give itself away to someone with no sign-in at all.
    const back = await answer(new Request(`https://share.example/s/${id}/head`), as(), () => made)

    expect(back.status).toBe(404)
    expect(await back.json()).toEqual({ error: 'none' })
  })

  it('a watch or a channel path asked with no sign-in says none, and looks at nothing', async () => {
    const id = 'teamtokenless001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    const looks: string[] = []
    const counted: Env = {
      ...as(),
      RECORDS: {
        ...store,
        async get(rid: string) {
          looks.push(rid)
          return store.get(rid)
        },
      } as never,
    }

    // A write with no Authorization used to be looked up and answered 401 on a live team link against 404 on a
    // name nothing was kept under — an id one can test the existence of without signing in.
    const watch = await answer(new Request(`https://share.example/s/${id}/watch`, { method: 'PUT' }), counted, () => made)
    expect(watch.status).toBe(404)
    expect(await watch.json()).toEqual({ error: 'none' })

    const channel = await answer(
      new Request(`https://share.example/s/${id}/hooks`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }),
      }),
      counted,
      () => made,
    )
    expect(channel.status).toBe(404)
    expect(await channel.json()).toEqual({ error: 'none' })

    // Both were refused before any look in Firestore, and no channel was wired by either ask.
    expect(looks).toEqual([])
    expect(await store.hooks(id)).toEqual([])
  })

  it.each([
    ['GET', '', '01'],
    ['GET', '/head', '02'],
    ['GET', '/versions', '03'],
    ['GET', '/versions/1', '04'],
    ['PUT', '/watch', '05'],
    ['DELETE', '/watch', '06'],
    ['GET', '/hooks', '07'],
    ['PUT', '/hooks', '08'],
    ['DELETE', '/hooks/1', '09'],
    ['POST', '/hooks/1', '10'],
  ] as const)('answers a live team link and a missing id the same for %s /s/<id>%s with an unverifiable or missing bearer', async (method, suffix, tag) => {
    const liveId = `teamoracle0000${tag}`
    const missingId = `teammissin0000${tag}`
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', liveId)
    const unverified: Env = { ...as(), verifyFirebase: async () => null }
    const wrongProvider: Env = { ...as(), verifyFirebase: async () => ({ ...who, signInProvider: 'password' }) }
    const stale: Env = as({ authTime: Math.floor((made - 8 * DAY) / 1000) })

    for (const settings of [unverified, wrongProvider, stale]) {
      const live = await answer(new Request(`https://share.example/s/${liveId}${suffix}`, { method, headers: { Authorization: 'Bearer not-a-token' } }), settings, () => made)
      const missing = await answer(new Request(`https://share.example/s/${missingId}${suffix}`, { method, headers: { Authorization: 'Bearer not-a-token' } }), settings, () => made)
      expect([live.status, await live.json()]).toEqual([401, { error: 'word' }])
      expect([missing.status, await missing.json()]).toEqual([401, { error: 'word' }])
    }

    for (const headers of [{}, { Authorization: 'not-a-bearer' }] as Record<string, string>[]) {
      const live = await answer(new Request(`https://share.example/s/${liveId}${suffix}`, { method, headers }), unverified, () => made)
      const missing = await answer(new Request(`https://share.example/s/${missingId}${suffix}`, { method, headers }), unverified, () => made)
      expect([live.status, await live.json()]).toEqual([404, { error: 'none' }])
      expect([missing.status, await missing.json()]).toEqual([404, { error: 'none' }])
    }
  })

  /** Asks the same of a live team link, an expired one and an id nothing was kept under, and returns the three answers. */
  const probeBareLink = async (method: 'PUT' | 'DELETE', settings: Env, headers: Record<string, string>, body?: BodyInit) => {
    const at = made + 2 * DAY
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', 'teamprobe0000001')
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', 'teamprobe0000002')
    records.set('teamprobe0000002', { ...records.get('teamprobe0000002')!, expiresAt: new Date(made + DAY) })
    const answers = []
    for (const id of ['teamprobe0000001', 'teamprobe0000002', 'teamprobe0000003']) {
      const back = await answer(new Request(`https://share.example/s/${id}`, { method, headers, ...(method === 'PUT' ? { body: body ?? 'not sealed' } : {}) }), settings, () => at)
      answers.push([back.status, await back.json()])
    }
    return answers
  }

  it.each([[{}], [{ Authorization: 'Bearer ' }], [{ Authorization: 'Basic x' }]] as Record<string, string>[][])('answers a bare DELETE or PUT with only an edit word the same for a live team link and a missing id (%j)', async (auth) => {
    const headers = { ...auth, 'X-Sruja-Edit': WORD }
    for (const back of await probeBareLink('DELETE', as(), headers)) expect(back).toEqual([404, { error: 'none' }])

    // No proof that a person asked: refused as any anonymous upload is.
    for (const back of await probeBareLink('PUT', as(), headers)) expect(back).toEqual([403, { error: 'proof' }])
    expect(records.has('teamprobe0000001')).toBe(true)
  })

  it('answers a bare DELETE or PUT on a sign-in over seven days old the same for a live team link and a missing id', async () => {
    const stale = as({ authTime: Math.floor((made - 8 * DAY) / 1000) })
    const headers = { Authorization: 'Bearer firebase' }
    for (const back of await probeBareLink('DELETE', stale, headers)) expect(back).toEqual([401, { error: 'word' }])
    for (const back of await probeBareLink('PUT', stale, headers)) expect(back).toEqual([400, { error: 'shape' }])
    expect(records.has('teamprobe0000001')).toBe(true)
  })

  it('never replaces a live team link with a sealed share, whoever sends it', async () => {
    const id = 'teamprobe0000004'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    const before = records.get(id)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true }))))
    for (const headers of [{ 'X-Sruja-Proof': 'proof' }, { Authorization: 'Bearer firebase' }] as Record<string, string>[]) {
      const back = await put({ headers }, as(), `/s/${id}`)
      expect([back.status, await back.json()]).toEqual([403, { error: 'word' }])
    }
    expect(records.get(id)).toEqual(before)
    expect(await as().SHARES.head(id)).toBeNull()
  })

  it('still lets an owner with an old sign-in stop their own sealed share', async () => {
    const id = 'anonstale0000001'
    expect((await put({ headers: { Authorization: 'Bearer firebase' } }, as(), `/s/${id}`)).status).toBe(201)
    const stale = as({ authTime: Math.floor((made - 8 * DAY) / 1000) })
    expect((await answer(new Request(`https://share.example/s/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer firebase' } }), stale, () => made)).status).toBe(204)
  })

  it('still opens a live anonymous sealed share with no Firestore record on an unverifiable bearer', async () => {
    const anonId = 'anonsealed000001'
    expect((await put({}, env, `/s/${anonId}`)).status).toBe(201)
    expect(records.has(anonId)).toBe(false)

    const unverified: Env = { ...as(), verifyFirebase: async () => null }
    const wrongProvider: Env = { ...as(), verifyFirebase: async () => ({ ...who, signInProvider: 'password' }) }
    const stale: Env = as({ authTime: Math.floor((made - 8 * DAY) / 1000) })

    for (const settings of [unverified, wrongProvider, stale]) {
      const back = await answer(new Request(`https://share.example/s/${anonId}`, { headers: { Authorization: 'Bearer not-a-token' } }), settings, () => made)
      expect(back.status).toBe(200)
      expect([...new Uint8Array(await back.arrayBuffer())]).toEqual(BYTES)
    }
  })

  it('answers 401 word for an expired anonymous sealed share with no Firestore record on an unverifiable bearer', async () => {
    const expiredId = 'anonexpired00001'
    expect((await put({}, env, `/s/${expiredId}`)).status).toBe(201)
    expect(records.has(expiredId)).toBe(false)

    const unverified: Env = { ...as(), verifyFirebase: async () => null }
    const back = await answer(
      new Request(`https://share.example/s/${expiredId}`, { headers: { Authorization: 'Bearer not-a-token' } }),
      unverified,
      () => made + 365 * DAY + 1,
    )
    expect(back.status).toBe(401)
    expect(await back.json()).toEqual({ error: 'word' })
    const after = await answer(new Request(`https://share.example/s/${expiredId}`), unverified, () => made + 365 * DAY + 1)
    expect(after.status).toBe(404)
    expect(await after.json()).toEqual({ error: 'none' })
  })

  it('still opens a public mode:link sealed share when the caller sends an unverifiable bearer', async () => {
    const publicId = 'publiclink000001'
    await put({ headers: { Authorization: 'Bearer firebase' } }, as(), `/s/${publicId}`)
    records.set(publicId, {
      id: publicId,
      ownerUid: who.uid,
      mode: 'link',
      title: 'Public',
      createdAt: new Date(made),
      updatedAt: new Date(made),
      expiresAt: new Date(made + 365 * DAY),
    })

    const unverified: Env = { ...as(), verifyFirebase: async () => null }
    const back = await answer(new Request(`https://share.example/s/${publicId}`, { headers: { Authorization: 'Bearer not-a-token' } }), unverified, () => made)

    expect(back.status).toBe(200)
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual(BYTES)
  })

  it('versions lists every version without a diagram body', async () => {
    const id = 'teamhist00000001'
    await teamPut({ title: 'Checkout', diagram: { name: 'first' }, note: 'first' }, as(), 'PUT', id)
    await teamPut({ title: 'Checkout', diagram: { name: 'second' }, note: 'second' }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    const back = await teamPut(null, as(), 'GET', `${id}/versions`)
    expect(back.status).toBe(200)
    const body = await back.json()
    expect(body).toEqual({
      versions: [
        { n: 1, publishedAt: new Date(made).toISOString(), publishedBy: 'maker@example.com', note: 'first', summary: '' },
        { n: 2, publishedAt: new Date(made).toISOString(), publishedBy: 'maker@example.com', note: 'second', summary: '' },
      ],
    })
    expect(JSON.stringify(body)).not.toContain('diagram')
  })

  it('one version answers its diagram', async () => {
    const id = 'teamone000000001'
    await teamPut({ title: 'Checkout', diagram: { name: 'first' } }, as(), 'PUT', id)
    await teamPut({ title: 'Checkout', diagram: { name: 'second' } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    const back = await teamPut(null, as(), 'GET', `${id}/versions/1`)
    expect(back.status).toBe(200)
    expect(await back.json()).toEqual({
      diagram: { name: 'first' },
      version: 1,
      linkMadeAt: new Date(made).toISOString(),
      note: '',
      publishedAt: new Date(made).toISOString(),
      publishedBy: 'maker@example.com',
      summary: '',
    })

    const missing = await teamPut(null, as(), 'GET', `${id}/versions/3`)
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'none' })

    // A version is numbered from one; nothing is kept at zero.
    const zero = await teamPut(null, as(), 'GET', `${id}/versions/0`)
    expect(zero.status).toBe(404)
    expect(await zero.json()).toEqual({ error: 'none' })
  })

  it('one version reports the current link identity after a stopped id is reused', async () => {
    const id = 'teamreuse0000001'
    const firstMade = made
    await teamPut({ title: 'First', diagram: { name: 'first' } }, as(), 'PUT', id)
    const firstVersion = await (await teamPut(null, as(), 'GET', `${id}/versions/1`)).json()
    expect(firstVersion.linkMadeAt).toBe(new Date(firstMade).toISOString())

    await teamPut(null, as(), 'DELETE', id)
    const secondMade = firstMade + 60_000
    const headers = { Authorization: 'Bearer firebase', 'Content-Type': 'application/json' }
    const recreate = await answer(
      new Request(`https://share.example/s/${id}`, { method: 'PUT', headers, body: JSON.stringify({ title: 'Second', diagram: { name: 'second' } }) }),
      as(),
      () => secondMade,
    )
    expect(recreate.status).toBe(201)

    const secondVersion = await (
      await answer(new Request(`https://share.example/s/${id}/versions/1`, { headers: { Authorization: 'Bearer firebase' } }), as(), () => secondMade)
    ).json()
    expect(secondVersion.linkMadeAt).toBe(new Date(secondMade).toISOString())
    expect(secondVersion.linkMadeAt).not.toBe(firstVersion.linkMadeAt)
    expect(secondVersion.diagram).toEqual({ name: 'second' })
  })

  it('every new path refuses an expired link', async () => {
    const id = 'teamexpired00001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    records.set(id, { ...records.get(id)!, expiresAt: new Date(MADE - 1000) })

    const head = await teamPut(null, as(), 'GET', `${id}/head`)
    expect(head.status).toBe(404)
    expect(await head.json()).toEqual({ error: 'none' })

    const versions = await teamPut(null, as(), 'GET', `${id}/versions`)
    expect(versions.status).toBe(404)
    expect(await versions.json()).toEqual({ error: 'none' })

    const one = await teamPut(null, as(), 'GET', `${id}/versions/1`)
    expect(one.status).toBe(404)
    expect(await one.json()).toEqual({ error: 'none' })

    const watch = await teamPut(null, as({ uid: 'user-2' }), 'PUT', `${id}/watch`)
    expect(watch.status).toBe(404)
    expect(await watch.json()).toEqual({ error: 'none' })

    const stop = await teamPut(null, as({ uid: 'user-2' }), 'DELETE', `${id}/watch`)
    expect(stop.status).toBe(404)
    expect(await stop.json()).toEqual({ error: 'none' })
  })

  it('a teammate may watch and stop', async () => {
    const id = 'teamwatch0000001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)

    const watch = await teamPut(null, as({ uid: 'user-2', email: 'mate@example.com' }), 'PUT', `${id}/watch`)
    expect(watch.status).toBe(200)
    expect(await watch.json()).toEqual({ watching: true })
    // The teammate watches having seen the version there is now; the owner's own watcher sits beside it.
    // The watcher doc carries the expiry of the link at the moment they watched, so it goes when the link goes.
    expect((await store.watchers(id)).find((one) => one.uid === 'user-2')).toEqual({
      uid: 'user-2',
      since: new Date(made),
      lastSeenVersion: 1,
      expiresAt: new Date(made + 90 * DAY),
    })

    const stop = await teamPut(null, as({ uid: 'user-2', email: 'mate@example.com' }), 'DELETE', `${id}/watch`)
    expect(stop.status).toBe(204)
    expect((await store.watchers(id)).some((one) => one.uid === 'user-2')).toBe(false)
  })

  it('another Workspace cannot watch', async () => {
    const id = 'teamwatchref0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)

    const other = await teamPut(null, as({ uid: 'user-2', hd: 'other.example' }), 'PUT', `${id}/watch`)
    expect(other.status).toBe(403)
    expect(await other.json()).toEqual({ error: 'team' })

    const personal = await teamPut(null, as({ uid: 'user-2', hd: undefined }), 'PUT', `${id}/watch`)
    expect(personal.status).toBe(403)
    expect(await personal.json()).toEqual({ error: 'team' })

    const stale = await teamPut(null, as({ uid: 'user-2', authTime: Math.floor((made - 8 * DAY) / 1000) }), 'PUT', `${id}/watch`)
    expect(stale.status).toBe(401)
    expect(await stale.json()).toEqual({ error: 'word' })

    // Stopping is refused the same way, and nothing was kept of any of these tries.
    expect((await teamPut(null, as({ uid: 'user-2', hd: 'other.example' }), 'DELETE', `${id}/watch`)).status).toBe(403)
    expect((await store.watchers(id)).some((one) => one.uid === 'user-2')).toBe(false)
  })

  it('the owner watches from the start and may stop', async () => {
    const id = 'teamownwatch0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)

    expect(await store.watchers(id)).toEqual([{ uid: 'user-1', since: new Date(made), lastSeenVersion: 1, expiresAt: new Date(made + 90 * DAY) }])

    const stop = await teamPut(null, as(), 'DELETE', `${id}/watch`)
    expect(stop.status).toBe(204)
    expect(await store.watchers(id)).toEqual([])

    // Publishing after stopping does not put the owner back.
    await teamPut({ title: 'Checkout', diagram: { name: 'second' } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    expect(await store.watchers(id)).toEqual([])
  })

  it('opening the link sets lastSeenVersion', async () => {
    const id = 'teamopenseen0001'
    const mate = async () => (await store.watchers(id)).find((one) => one.uid === 'user-2')
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut(null, as({ uid: 'user-2', email: 'mate@example.com' }), 'PUT', `${id}/watch`)
    expect(await mate()).toMatchObject({ uid: 'user-2', lastSeenVersion: 1 })

    await teamPut({ title: 'Checkout', diagram: { name: 'second' } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    // A publish alone says nothing about what the teammate has seen.
    expect(await mate()).toMatchObject({ uid: 'user-2', lastSeenVersion: 1 })

    await teamPut(null, as({ uid: 'user-2', email: 'mate@example.com' }), 'GET', id)
    expect(await mate()).toMatchObject({ uid: 'user-2', lastSeenVersion: 2 })
  })

  it('me/watching lists watched links with the unseen parts', async () => {
    const id = 'teamwatchlist001'
    const older = 'teamwatcholder01'
    const reader = { uid: 'user-3', email: 'reader@example.com' }
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut(null, as(reader), 'PUT', `${id}/watch`)
    const note = 'Payments now writes to the outbox'
    const summary = '+ Outbox (queue)'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] }, note, summary }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })

    // A second link the teammate watches, published before the first one.
    await teamPut({ title: 'Older', diagram: { blocks: [] } }, as(), 'PUT', older)
    await teamPut(null, as(reader), 'PUT', `${older}/watch`)
    records.set(older, { ...records.get(older)!, publishedAt: new Date(made - 60 * 1000) })

    const rows = await watchingList(store, { ...who, ...reader }, MADE)
    expect(rows.map((one) => one.id)).toEqual([id, older])
    // The row carries both the summary and the note when present.
    expect(rows[0]).toEqual({ id, title: 'Checkout', latestVersion: 2, lastSeenVersion: 1, note, summary, publishedAt: new Date(made).toISOString() })

    // Opening the link counts the newest version as seen.
    await teamPut(null, as(reader), 'GET', id)
    expect((await watchingList(store, { ...who, ...reader }, MADE))[0]).toMatchObject({ id, lastSeenVersion: 2 })

    // A link whose time ran out is not listed, and one that is gone is not either.
    records.set(id, { ...records.get(id)!, expiresAt: new Date(MADE - 1000) })
    expect((await watchingList(store, { ...who, ...reader }, MADE)).map((one) => one.id)).toEqual([older])
    records.delete(older)
    expect(await watchingList(store, { ...who, ...reader }, MADE)).toEqual([])
  })

  it('the owner adds a hook and sees only its host and last four', async () => {
    const id = 'teamhookadd00001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)

    const added = await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    expect(added.status).toBe(201)
    expect(await added.json()).toEqual({ n: 1, host: 'hooks.slack.com', last4: 'wxyz' })

    const list = await teamPut(null, as(), 'GET', `${id}/hooks`)
    expect(list.status).toBe(200)
    const body = await list.json()
    expect(body).toEqual({ hooks: [{ n: 1, host: 'hooks.slack.com', last4: 'wxyz', failures: 0, disabled: false }] })
    // The url itself never leaves the server; the host and the last four characters are all a page gets.
    const said = JSON.stringify(body)
    expect(said).not.toContain('url')
    expect(said).not.toContain('https://hooks.slack.com/services/ABCD/wxyz')
  })

  it('a url on another host is refused before anything is fetched', async () => {
    const id = 'teamhookevil0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    clearTold()

    const refused = await teamPut({ url: 'https://evil.example/x' }, as(), 'PUT', `${id}/hooks`)
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({ error: 'word' })

    expect(told).toEqual([])
    expect(await store.hooks(id)).toEqual([])
  })

  it('a channel spoken over plain http is refused before anything is fetched', async () => {
    const id = 'teamhookplain001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    clearTold()

    const plain = await teamPut({ url: 'http://hooks.slack.com/services/ABCD' }, as(), 'PUT', `${id}/hooks`)
    expect(plain.status).toBe(400)
    expect(await plain.json()).toEqual({ error: 'word' })

    expect(told).toEqual([])
    expect(await store.hooks(id)).toEqual([])
  })

  it('a teammate who is not the owner cannot read, add, remove or test a hook', async () => {
    const id = 'teamhookmate0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    clearTold()
    const mate = as({ uid: 'user-2', email: 'mate@example.com' })

    const listed = await teamPut(null, mate, 'GET', `${id}/hooks`)
    expect(listed.status).toBe(403)
    expect(await listed.json()).toEqual({ error: 'word' })

    const added = await teamPut({ url: 'https://hooks.slack.com/services/ABCD/second' }, mate, 'PUT', `${id}/hooks`)
    expect(added.status).toBe(403)
    expect(await added.json()).toEqual({ error: 'word' })

    const taken = await teamPut(null, mate, 'DELETE', `${id}/hooks/1`)
    expect(taken.status).toBe(403)
    expect(await taken.json()).toEqual({ error: 'word' })

    const tried = await teamPut(null, mate, 'POST', `${id}/hooks/1`)
    expect(tried.status).toBe(403)
    expect(await tried.json()).toEqual({ error: 'word' })

    expect(await store.hooks(id)).toHaveLength(1)
    expect(told).toEqual([])
  })

  it('a fourth hook is refused', async () => {
    const id = 'teamhookfour0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    for (const part of ['one', 'two', 'three']) {
      const made = await teamPut({ url: `https://hooks.slack.com/services/ABCD/${part}` }, as(), 'PUT', `${id}/hooks`)
      expect(made.status).toBe(201)
    }
    expect(await store.hooks(id)).toHaveLength(3)

    const fourth = await teamPut({ url: 'https://chat.googleapis.com/v1/spaces/xxxx/messages' }, as(), 'PUT', `${id}/hooks`)
    expect(fourth.status).toBe(400)
    expect(await fourth.json()).toEqual({ error: 'hooks' })
    expect(await store.hooks(id)).toHaveLength(3)
  })

  it('a hook number that was never kept says none', async () => {
    const id = 'teamhooknone0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)

    const gone = await teamPut(null, as(), 'DELETE', `${id}/hooks/9`)
    expect(gone.status).toBe(404)
    expect(await gone.json()).toEqual({ error: 'none' })
    expect((await store.hooks(id)).map((one) => one.n)).toEqual([1])
  })

  it('a test message is posted, and a failed one says hook', async () => {
    const id = 'teamhooktest0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    clearTold()

    const sent = await teamPut(null, as(), 'POST', `${id}/hooks/1`)
    expect(sent.status).toBe(200)
    expect(await sent.json()).toEqual({ sent: true })
    expect(told).toEqual([{ url: 'https://hooks.slack.com/services/ABCD/wxyz', text: 'Test from Sruja. Updates to Checkout will be told here.' }])

    clearTold()
    const failed = await teamPut(null, as(undefined, async () => false), 'POST', `${id}/hooks/1`)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toEqual({ error: 'hook' })
  })

  it('a test message counts against how often one person may act', async () => {
    const id = 'teamhooklimit001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    clearTold()
    const limit = vi.fn(async () => ({ success: false }))

    const refused = await teamPut(null, { ...as(), UPLOADS: { limit } }, 'POST', `${id}/hooks/1`)

    expect(refused.status).toBe(429)
    expect(await refused.json()).toEqual({ error: 'often' })
    expect(limit).toHaveBeenCalledWith({ key: 'hook-test:user-1' })
    // Nothing was sent to the channel.
    expect(told).toEqual([])
  })

  it('refuses a channel test when access changes during the account limit check', async () => {
    const id = 'teamhookscope001'
    expect((await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)).status).toBe(201)
    expect((await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)).status).toBe(201)
    await settled()
    clearTold()

    let signalEntered!: () => void
    let release!: () => void
    const entered = new Promise<void>((resolve) => { signalEntered = resolve })
    const paused = new Promise<void>((resolve) => { release = resolve })
    const limit = async () => {
      signalEntered()
      await paused
      return { success: true }
    }
    const testing = teamPut(null, { ...as(), UPLOADS: { limit } }, 'POST', `${id}/hooks/1`)
    await entered
    records.set(id, { ...records.get(id)!, access: { audience: 'named', readers: [], publishers: [], changes: [] } })
    release()

    const refused = await testing
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({ error: 'private-channel' })
    expect(told).toEqual([])
  })

  it('a hook that fails three times in a row is switched off', async () => {
    const id = 'teamhookcutoff01'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    const failing = as(undefined, async () => false)

    for (let version = 1; version <= 2; version++) {
      const publish = await teamPut({ title: 'Checkout', diagram: {} }, failing, 'PUT', id, { [VERSION_HEADER]: String(version) })
      expect(publish.status).toBe(200)
      await settled()
      // One and two failures leave the channel on.
      expect((await store.hooks(id))[0]).toMatchObject({ failures: version, disabled: false })
    }

    const third = await teamPut({ title: 'Checkout', diagram: {} }, failing, 'PUT', id, { [VERSION_HEADER]: '3' })
    expect(third.status).toBe(200)
    await settled()
    // Only the third miss in a row switches it off.
    expect((await store.hooks(id))[0]).toMatchObject({ failures: 3, disabled: true })

    clearTold()
    await teamPut({ title: 'Checkout', diagram: {} }, failing, 'PUT', id, { [VERSION_HEADER]: '4' })
    await settled()
    // A channel that is off is not told again.
    expect(told).toEqual([])
  })

  it('a channel taken away while the post is on its way is not brought back', async () => {
    const id = 'teamhookgone0001'
    await teamPut({ title: 'Checkout', diagram: {} }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    // The post stands on a gate the test holds, so the bookkeeping after it can be raced with a removal.
    let reached = false
    let letThrough = () => {}
    const gated = as(
      undefined,
      () =>
        new Promise<boolean>((through) => {
          reached = true
          letThrough = () => through(true)
        }),
    )

    const publish = teamPut({ title: 'Checkout', diagram: {} }, gated, 'PUT', id, { [VERSION_HEADER]: '1' })
    await settled()
    expect(reached).toBe(true)

    // While the post stands waiting, the owner takes the channel away.
    await teamPut(null, as(), 'DELETE', `${id}/hooks/1`)
    expect(await store.hooks(id)).toEqual([])

    letThrough()
    await publish
    await settled()
    // The counting of the post did not put the channel back, url and all.
    expect(await store.hooks(id)).toEqual([])
  })

  it('a publish tells the channels after the reply is built', async () => {
    const id = 'teamhooknotify01'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    clearTold()

    const note = 'Payments now writes to the outbox'
    const again = await teamPut({ title: 'Checkout', diagram: { blocks: [] }, note, summary: 'Checkout flow: one look' }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    expect(again.status).toBe(200)
    expect((await again.json()).version).toBe(2)

    await settled()
    expect(told).toHaveLength(1)
    expect(told[0]!.url).toBe('https://hooks.slack.com/services/ABCD/wxyz')
    expect(told[0]!.text).toContain('— v2 by maker@example.com')
    expect(told[0]!.text).toContain(note)
    expect(told[0]!.text).toContain('Checkout flow: one look')
    expect(told[0]!.text.endsWith(`Open where it changed: https://sruja.ai/#s=${id}`)).toBe(true)
  })

  it('keeps a landing sent with a publish and gives it back with the head, the history, the version and the Watching row', async () => {
    const id = 'teamlanding00001'
    const mate = { uid: 'user-4', email: 'mate4@example.com' }
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut(null, as(mate), 'PUT', `${id}/watch`)

    const landing = { diagram: 'top', block: 'queue1' }
    const v2 = await teamPut({ title: 'Checkout', diagram: { blocks: [] }, landing }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    expect(v2.status).toBe(200)

    const head = await (await teamPut(null, as(), 'GET', `${id}/head`)).json()
    expect(head.landing).toEqual(landing)

    const history = await (await teamPut(null, as(), 'GET', `${id}/versions`)).json()
    expect(history.versions[1].landing).toEqual(landing)

    const one = await (await teamPut(null, as(), 'GET', `${id}/versions/2`)).json()
    expect(one.landing).toEqual(landing)

    const watching = await watchingList(store, { ...who, ...mate }, MADE)
    expect(watching[0]?.landing).toEqual(landing)
  })

  it('drops a landing whose ids are not plain ids, and still publishes', async () => {
    const id = 'teambadland00001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)

    const res = await teamPut({ title: 'Checkout', diagram: { blocks: [] }, landing: { diagram: '<script>', block: 'x'.repeat(500) } }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    expect(res.status).toBe(200)

    const head = await (await teamPut(null, as(), 'GET', `${id}/head`)).json()
    expect(head).not.toHaveProperty('landing')
  })

  it('answers no landing for a version published before landings', async () => {
    const id = 'teamnoland000001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)

    const head = await (await teamPut(null, as(), 'GET', `${id}/head`)).json()
    expect(head).not.toHaveProperty('landing')

    const history = await (await teamPut(null, as(), 'GET', `${id}/versions`)).json()
    expect(history.versions[0]).not.toHaveProperty('landing')
  })

  it('tells a channel the link to where it changed', async () => {
    const id = 'teamhookland0001'
    await teamPut({ title: 'Checkout', diagram: { blocks: [] } }, as(), 'PUT', id)
    await teamPut({ url: 'https://hooks.slack.com/services/ABCD/wxyz' }, as(), 'PUT', `${id}/hooks`)
    clearTold()

    const landing = { diagram: 'top', block: 'queue1' }
    await teamPut({ title: 'Checkout', diagram: { blocks: [] }, note: 'Added queue', summary: '+ Queue', landing }, as(), 'PUT', id, { [VERSION_HEADER]: '1' })
    await settled()

    expect(told).toHaveLength(1)
    expect(told[0]!.text.split('\n').at(-1)).toBe(`Open where it changed: ${noticeLink('https://sruja.ai', id, landing)}`)
  })
})

describe('noticeLink', () => {
  it('links to the top without a landing', () => {
    expect(noticeLink('https://sruja.ai', 'teamhook000001')).toBe('https://sruja.ai/#s=teamhook000001')
  })

  it('links to the diagram and block of a landing', () => {
    expect(noticeLink('https://sruja.ai', 'teamhook000001', { diagram: 'top', block: 'queue1' })).toBe('https://sruja.ai/#s=teamhook000001&d=top&b=queue1')
  })
})

describe('the hosts a webhook may name', () => {
  it('takes one of the named hosts, and a tenant host under a known suffix', () => {
    expect(hookHostOk('https://hooks.slack.com/services/ABCD/wxyz')).toBe(true)
    expect(hookHostOk('https://chat.googleapis.com/v1/spaces/xxxx/messages')).toBe(true)
    expect(hookHostOk('https://billing.webhook.office.com/x')).toBe(true)
    expect(hookHostOk('https://north.logic.azure.com/x')).toBe(true)
  })

  it('refuses a url that is no url at all', () => {
    expect(hookHostOk('not a url')).toBe(false)
  })

  it('refuses a named host spoken over plain http', () => {
    expect(hookHostOk('http://hooks.slack.com/services/ABCD')).toBe(false)
    expect(hookHostOk('http://chat.googleapis.com/v1/spaces/xxxx/messages')).toBe(false)
  })

  it('refuses a named host on a spoken port, and keeps the default port', () => {
    expect(hookHostOk('https://hooks.slack.com:8443/services/ABCD')).toBe(false)
    expect(hookHostOk('https://north.logic.azure.com:8443/x')).toBe(false)
    expect(hookHostOk('https://hooks.slack.com:443/services/ABCD')).toBe(true)
  })
})

describe('what a channel is told', () => {
  it('is the headline, the note, the first twenty lines of what changed, and the link last', () => {
    const summary = Array.from({ length: 23 }, (_, at) => `line ${at + 1}`).join('\n')
    const said = hookMessage({
      title: 'Checkout',
      version: 7,
      by: 'maker@example.com',
      note: 'Payments now writes to the outbox',
      summary,
      link: 'https://sruja.ai/#s=teamhook000001',
    })
    const lines = said.split('\n')
    expect(lines[0]).toBe('Checkout — v7 by maker@example.com')
    expect(lines[1]).toBe('Payments now writes to the outbox')
    expect(lines.slice(2, 22)).toEqual(Array.from({ length: 20 }, (_, at) => `line ${at + 1}`))
    expect(lines[22]).toBe('and 3 more changes')
    expect(lines[23]).toBe('Open where it changed: https://sruja.ai/#s=teamhook000001')
    expect(lines).toHaveLength(24)
  })

  it('says nothing where there is nothing to say', () => {
    const said = hookMessage({ title: 'Checkout', version: 1, by: 'maker@example.com', note: '', summary: '', link: 'https://sruja.ai/#s=teamhook000001' })
    expect(said.split('\n')).toEqual(['Checkout — v1 by maker@example.com', 'Open where it changed: https://sruja.ai/#s=teamhook000001'])
  })
})

describe('a team id and a sealed id cannot replace each other', () => {
  const made = MADE
  const who = { uid: 'user-1', hd: 'example.com', authTime: Math.floor(made / 1000), signInProvider: 'google.com' as const }
  const records = new Map<string, ShareRecord>()
  const store = {
    async get(id: string) {
      return records.get(id) ?? null
    },
    async put(id: string, record: Omit<ShareRecord, 'id'>) {
      records.set(id, { id, ...record })
    },
    async delete(id: string) {
      records.delete(id)
    },
    async listFor() {
      return []
    },
    async versions() {
      return []
    },
    async publishVersion(id: string, record: Omit<ShareRecord, 'id'>) {
      records.set(id, { id, ...record })
      return 'ok' as const
    },
    async changeAccess() {
      return 'gone' as const
    },
    async cancelFirstPublish() {
      return 'not-made' as const
    },
    async deleteTeam(id: string, _link: LinkIdentity) {
      records.delete(id)
    },
    async watchers() {
      return []
    },
    async watch() {},
    async unwatch() {},
    async setLastSeen() {},
    async watchingFor() {
      return []
    },
  }
  const asTeam = (): Env => ({
    ...env,
    RECORDS: store as never,
    verifyFirebase: async () => who,
    ALLOWED_ORIGINS: 'https://sruja.ai',
    TURNSTILE_SITE_KEY: '0x4AAA',
    TURNSTILE_SECRET_KEY: '0x4BBB',
  })
  const teamPut = (id: string) =>
    answer(
      new Request(`https://share.example/s/${id}`, {
        method: 'PUT',
        headers: { Authorization: 'Bearer firebase', 'Content-Type': 'application/json', Origin: 'https://sruja.ai' },
        body: JSON.stringify({ title: 'Team', diagram: {} }),
      }),
      asTeam(),
      () => made,
    )

  it('will not let a team put take over an anonymous sealed share', async () => {
    const id = 'sealsteal0000001'
    await put({}, env, `/s/${id}`)

    const back = await teamPut(id)

    expect(back.status).toBe(403)
    expect(await back.json()).toEqual({ error: 'word' })
    // The sealed bytes are still what the old link opens.
    expect((await call('GET', `/s/${id}`)).status).toBe(200)
  })

  it('will not let an anonymous put replace a team link', async () => {
    const id = 'teamhide00000001'
    expect((await teamPut(id)).status).toBe(201)
    expect(records.get(id)?.mode).toBe('team')

    // No Firebase token: a plain sealed put. The record is still looked up because this is a write.
    const back = await put({}, { ...env, RECORDS: store as never }, `/s/${id}`)

    expect(back.status).toBe(403)
    expect(records.get(id)?.mode).toBe('team')
  })
})

describe('an owned anonymous link with a My links record', () => {
  it('can still be replaced by its word', async () => {
    const id = 'ownedlink0000001'
    const records = new Map<string, ShareRecord>()
    const store = {
      async get(rid: string) {
        return records.get(rid) ?? null
      },
      async put(rid: string, record: Omit<ShareRecord, 'id'>) {
        records.set(rid, { id: rid, ...record })
      },
      async delete(rid: string) {
        records.delete(rid)
      },
      async listFor() {
        return []
      },
    }
    await put({}, { ...env, RECORDS: store as never }, `/s/${id}`)
    // Task 5 writes this so the link shows under My links. It must not lock the word out.
    records.set(id, {
      id,
      ownerUid: 'user-1',
      mode: 'link',
      title: 'Owned',
      wordDigest: 'x',
      createdAt: new Date(MADE),
      updatedAt: new Date(MADE),
      expiresAt: new Date(MADE + DAY),
    })

    expect((await put({}, { ...env, RECORDS: store as never }, `/s/${id}`)).status).toBe(200)
    // The word replace keeps the record true: the owner stands, and the digest is the word's.
    expect(records.get(id)).toMatchObject({ ownerUid: 'user-1', wordDigest: await digest(WORD) })
  })

  it('keeps the owner when a signed non-owner replaces it by the word', async () => {
    const id = 'ownedlink0000003'
    const records = new Map<string, ShareRecord>()
    const store = {
      async get(rid: string) {
        return records.get(rid) ?? null
      },
      async put(rid: string, record: Omit<ShareRecord, 'id'>) {
        records.set(rid, { id: rid, ...record })
      },
      async delete(rid: string) {
        records.delete(rid)
      },
      async listFor() {
        return []
      },
    }
    const recorded: Env = { ...env, RECORDS: store as never }
    await put({}, recorded, `/s/${id}`)
    records.set(id, {
      id,
      ownerUid: 'user-1',
      mode: 'link',
      title: 'Owned',
      wordDigest: 'x',
      createdAt: new Date(MADE),
      updatedAt: new Date(MADE),
      expiresAt: new Date(MADE + DAY),
    })

    expect((await put({ headers: { Authorization: 'Bearer firebase' } }, { ...recorded, verifyFirebase: async () => ({ uid: 'user-2', hd: 'example.com', authTime: Math.floor(MADE / 1000), signInProvider: 'google.com' }) }, `/s/${id}`)).status).toBe(200)
    expect(records.get(id)?.ownerUid).toBe('user-1')
  })

  it('takes the My links record with it when the link is stopped', async () => {
    const id = 'ownedlink0000002'
    const records = new Map<string, ShareRecord>()
    const store = {
      async get(rid: string) {
        return records.get(rid) ?? null
      },
      async put(rid: string, record: Omit<ShareRecord, 'id'>) {
        records.set(rid, { id: rid, ...record })
      },
      async delete(rid: string) {
        records.delete(rid)
      },
      async listFor() {
        return []
      },
    }
    await put({}, { ...env, RECORDS: store as never }, `/s/${id}`)
    records.set(id, {
      id,
      ownerUid: 'user-1',
      mode: 'link',
      title: 'Owned',
      wordDigest: 'x',
      createdAt: new Date(MADE),
      updatedAt: new Date(MADE),
      expiresAt: new Date(MADE + DAY),
    })

    expect((await call('DELETE', `/s/${id}`, { headers: { 'X-Sruja-Edit': WORD } }, { ...env, RECORDS: store as never })).status).toBe(204)
    expect(records.get(id)).toBeUndefined()
  })
})
