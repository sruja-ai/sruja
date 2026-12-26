import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { describe, expect, it } from 'vitest'
import { PAGE, linkTestBed, raw } from '../testing/serveLinkHarness.ts'
import { MAX_LINK_CONNECTIONS } from './limits.ts'

describe('the local link server', () => {
  const bed = linkTestBed()
  const start = bed.start

  it('serves only what the list names, from the exact address it listens on', async () => {
    const { server, api, port } = await start()
    expect(server.origin).toBe(`http://127.0.0.1:${port}`)
    expect(server.url).toBe(`${server.origin}/#link=${new URL(server.url).hash.slice('#link='.length)}`)

    const page = await api('/')
    expect(page.status).toBe(200)
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await page.text()).toBe(PAGE)
    const script = await api('/assets/app.js')
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(await script.text()).toBe('console.log(1)')

    const head = await api('/', { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')

    for (const path of ['/nope.js', '/assets/', '/assets', '/index.html/', '/link', '/link/', '/STANDALONE.md', '/favicon.ico']) {
      expect((await api(path)).status, path).toBe(404)
    }
  })
  it('refuses every way of walking out of the list', async () => {
    const { port } = await start()
    for (const path of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/..%5csecret.txt', '/%00', '/assets/%2e%2e/%2e%2e/secret.txt', '//etc/hosts', '/link/../../secret.txt']) {
      const answer = await raw(port, 'GET', path, { host: `127.0.0.1:${port}` })
      expect([404, 400], path).toContain(answer.status)
      expect(answer.text, path).not.toContain('secret')
    }
    // An undecodable path is refused, not served.
    expect((await raw(port, 'GET', '/assets/%E0%A4%A', { host: `127.0.0.1:${port}` })).status).toBe(400)
  })
  it('sends the headers that keep the page to itself on every answer', async () => {
    const { api } = await start()
    for (const path of ['/', '/assets/app.js', '/nope']) {
      const answer = await api(path)
      expect(answer.headers.get('content-security-policy'), path).toContain("frame-ancestors 'none'")
      expect(answer.headers.get('content-security-policy'), path).toContain("script-src 'self' 'unsafe-eval' 'sha256-abc'")
      expect(answer.headers.get('x-content-type-options'), path).toBe('nosniff')
      expect(answer.headers.get('referrer-policy'), path).toBe('no-referrer')
      expect(answer.headers.get('cache-control'), path).toBe('no-store')
      // Another site's page may load a script from here, but may not read it back.
      expect(answer.headers.get('cross-origin-resource-policy'), path).toBe('same-origin')
    }
  })
  it('sends the same headers on the answers it writes itself for a request it cannot parse', async () => {
    const { port } = await start()
    const answer = await new Promise<string>((resolve, reject) => {
      const socket = connect(port, '127.0.0.1', () => socket.write('\x00\x01\x02\x03 garbage that is not HTTP at all\r\n\r\n'))
      let text = ''
      socket.on('data', (chunk: Buffer) => (text += chunk.toString()))
      socket.on('error', reject)
      socket.on('close', () => resolve(text))
    })
    expect(answer).toMatch(/^HTTP\/1\.1 400 /)
    expect(answer.toLowerCase()).toContain('x-content-type-options: nosniff')
    expect(answer.toLowerCase()).toContain('content-security-policy: default-src \'self\'')
    expect(answer.toLowerCase()).toContain('referrer-policy: no-referrer')
  })
  it('refuses a Host that is not the exact address served, and an Origin that is not its own', async () => {
    const { api, pair, port } = await start()
    for (const host of [`localhost:${port}`, `evil.example:${port}`, `127.0.0.1:${port + 1}`, `127.0.0.1`, `[::1]:${port}`, '127.0.0.1:80']) {
      for (const path of ['/', '/link/pair', '/link/file']) {
        expect((await raw(port, path === '/' ? 'GET' : 'POST', path, { host, 'content-type': 'application/json' }, path === '/' ? undefined : '{}')).status, `${host} ${path}`).toBe(403)
      }
    }
    // With no Host at all, the server's own parser already refuses it.
    expect([400, 403]).toContain((await raw(port, 'GET', '/', {}, undefined, false)).status)

    for (const origin of ['https://sruja.ai', `http://localhost:${port}`, `http://127.0.0.1:${port + 1}`, 'null', 'https://evil.example']) {
      const page = await api('/', { headers: { origin } })
      expect(page.status, origin).toBe(403)
      const paired = await api('/link/pair', { method: 'POST', body: { code: 'x' }, secret: null, headers: { origin } })
      expect(paired.status, origin).toBe(403)
    }
    // Its own origin is the one allowed, and a plain page request carries no Origin at all.
    expect((await api('/', { headers: { origin: `http://127.0.0.1:${port}` } })).status).toBe(200)
    expect((await pair()).status).toBe(200)
  })
  it('exchanges the code once for a secret, and says so to the command when a page comes without one', async () => {
    const { api, pair, onUnpaired, code } = await start()
    expect(code).toMatch(/^[A-Za-z0-9_-]{32,}$/)
    // Before anyone paired, a request without a secret is refused; the command hears of it once, since the page may have come too late for its code.
    expect((await api('/link/file')).status).toBe(401)
    expect((await api('/link/file')).status).toBe(401)
    expect(onUnpaired).toHaveBeenCalledTimes(1)

    const first = await pair()
    expect(first.status).toBe(200)
    expect(first.secret).toMatch(/^[A-Za-z0-9_-]{43,}$/)
    expect((await api('/link/file', { secret: first.secret })).status).toBe(200)
    expect(onUnpaired).toHaveBeenCalledTimes(1)

    // Used, wrong, or not a code: all refused alike, and the command is told once more.
    expect((await pair()).status).toBe(401)
    expect((await api('/link/pair', { method: 'POST', body: { code: 'wrong' }, secret: null })).status).toBe(401)
    expect((await api('/link/pair', { method: 'POST', body: {}, secret: null })).status).toBe(401)
    expect((await api('/link/file', { secret: 'not-the-secret' })).status).toBe(401)
    expect((await api('/link/file', { secret: null })).status).toBe(401)
    expect(onUnpaired).toHaveBeenCalledTimes(2)
    // A good request afterwards arms it again.
    expect((await api('/link/file', { secret: first.secret })).status).toBe(200)
    expect((await api('/link/file', { secret: 'not-the-secret' })).status).toBe(401)
    expect(onUnpaired).toHaveBeenCalledTimes(3)
  })
  it('answers the wrong method on a path with 405, and an unknown one with 404', async () => {
    const { api, pair } = await start()
    const { secret } = await pair()
    expect((await api('/link/pair', { secret, method: 'GET' })).status).toBe(405)
    expect((await api('/link/file', { secret, method: 'DELETE' })).status).toBe(405)
    expect((await api('/link/open', { secret, method: 'POST', body: {} })).status).toBe(405)
    expect((await api('/link/stop', { secret, method: 'GET' })).status).toBe(405)
    expect((await api('/link/nowhere', { secret })).status).toBe(404)
  })
  it('keeps two links apart: one link\'s code and secret are nothing to the other', async () => {
    const one = await start()
    const other = await start()
    expect(one.port).not.toBe(other.port)
    const foreign = await fetch(`${other.server.origin}/link/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: one.code }) })
    expect(foreign.status).toBe(401)
    const { secret } = await one.pair()
    expect((await other.api('/link/file', { secret })).status).toBe(401)
    expect((await other.api('/link/file', { headers: { authorization: `Bearer ${secret}` } })).status).toBe(401)
  })
  it('listens on 127.0.0.1 only, answers nothing on another address of this machine, and serves no more connections than the cap', async () => {
    const { port, api } = await start()
    // The same port on the loopback of IPv6, and on this machine's own LAN address: nothing answers there.
    await expect(fetch(`http://[::1]:${port}/`)).rejects.toThrow()
    const lan = Object.values(networkInterfaces()).flat().find((one) => one?.family === 'IPv4' && !one.internal)?.address
    if (lan !== undefined) await expect(fetch(`http://${lan}:${port}/`)).rejects.toThrow()
    else console.warn('no LAN address on this machine: the LAN check was not run')
    const idle = Array.from({ length: MAX_LINK_CONNECTIONS }, () => connect(port, '127.0.0.1'))
    await Promise.all(idle.map((socket) => new Promise<void>((done) => socket.once('connect', () => done()))))
    try {
      const extra = connect(port, '127.0.0.1')
      // The server drops it without a word, which the client sees as a reset.
      extra.on('error', () => undefined)
      const closed = new Promise<void>((done) => extra.once('close', () => done()))
      extra.once('connect', () => extra.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n'))
      await closed
    } finally {
      for (const socket of idle) socket.destroy()
    }
    // With room again, a request goes through. The server lets go of each closed socket as it hears of it, which is not the instant the client closed it.
    await expect.poll(async () => (await api('/').catch(() => null))?.status, { timeout: 5_000, interval: 50 }).toBe(200)
  })
  it('survives clients that hang up in the middle of a request on routes that never read their body', async () => {
    // A crash in the command is an uncaught exception here, which fails this file.
    const { port, api } = await start()
    const hungUp = Array.from({ length: 6 }, (_, at) => new Promise<void>((done) => {
      // Headers with a body promised, then gone before the body: refused before anything is read (wrong Host, or no secret).
      const socket = connect(port, '127.0.0.1', () => {
        socket.write(at % 2 === 0 ? 'POST /link/file HTTP/1.1\r\nHost: evil.example\r\nContent-Length: 100\r\n\r\n' : 'PUT /link/file HTTP/1.1\r\nContent-Length: 100\r\n\r\n{')
        setTimeout(() => socket.destroy(), 5)
      })
      socket.on('error', () => undefined)
      socket.once('close', () => done())
    }))
    await Promise.all(hungUp)
    expect((await api('/')).status).toBe(200)
  })
})
