import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { projectRoot } from '../mcp/paths.ts'
import type { EditorFiles } from './editorFiles.ts'
import { MAX_LINK_BODY_BYTES, MAX_LINK_CONNECTIONS } from './limits.ts'
import { linkedFileIn } from './linkedFile.ts'
import { createLinkSession } from './session.ts'
import { serveLink } from './serveLink.ts'
import type { LinkServer } from './serveLink.ts'

const PAGE = '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><script>window.ok = 1</script><script type="module" src="./assets/app.js"></script></head><body></body></html>'
const DIAGRAM = { version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } }], edges: [] }
const textOf = (diagram: unknown) => `${JSON.stringify(diagram, null, 2)}\n`

const editorOf = (files: Record<string, string>): EditorFiles => ({
  files: new Map(Object.entries(files).map(([path, text]) => [path, { bytes: Buffer.from(text), type: path.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' }])),
  page: files['index.html']!,
  policy: "default-src 'self'; script-src 'self' 'unsafe-eval' 'sha256-abc'; frame-ancestors 'none'",
})

/** One request sent raw, so the Host and Origin can be whatever a browser or another site would send. */
function raw(port: number, method: string, path: string, headers: Record<string, string>, body?: string, setHost = true): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers, setHost }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

describe('the local link server', () => {
  let base: string
  let project: string
  const servers: LinkServer[] = []

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'sruja-link-server-'))
    project = join(base, 'project')
    await writeFile(join(base, 'secret.txt'), 'secret')
    await mkdir(join(project, 'architecture'), { recursive: true })
    await writeFile(join(project, 'architecture', 'orders.json'), textOf(DIAGRAM))
  })

  afterAll(async () => {
    for (const server of servers) await server.close()
    await rm(base, { recursive: true, force: true })
  })

  /** The stray files a save could leave in the architecture folder: a temporary file starts with a dot. */
  async function temporaryFiles() {
    return (await readdir(join(project, 'architecture'))).filter((name) => name.startsWith('.'))
  }

  async function start(editor = editorOf({ 'index.html': PAGE, 'assets/app.js': 'console.log(1)' })) {
    const roots = [await projectRoot(project)]
    const session = createLinkSession({ file: join(project, 'architecture', 'orders.json') })
    const onUnpaired = vi.fn()
    const server = await serveLink({
      session,
      file: await linkedFileIn(join(project, 'architecture', 'orders.json'), roots),
      roots,
      editor,
      registry: nodeRegistry(),
      onUnpaired,
    })
    servers.push(server)
    const code = new URL(server.url).hash.slice('#link='.length)
    const api = (path: string, init: { method?: string; body?: unknown; secret?: string | null; headers?: Record<string, string> } = {}) =>
      fetch(`${server.origin}${path}`, {
        method: init.method ?? 'GET',
        headers: { ...(init.secret === null ? {} : { authorization: `Bearer ${init.secret ?? ''}` }), ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers },
        ...(init.body === undefined ? {} : { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) }),
      })
    const pair = async () => {
      const answer = await api('/link/pair', { method: 'POST', body: { code }, secret: null })
      return { status: answer.status, secret: ((await answer.json()) as { secret?: string }).secret ?? '' }
    }
    return { server, session, onUnpaired, api, pair, code, port: server.port }
  }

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
    }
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

  it('reads the one file, saves it only with the revision it was opened with, and never over a change on disk', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    expect(session.fileRevision).toBeNull()
    const opened = (await (await api('/link/file', { secret })).json()) as { name: string; path: string; revision: string; text: string }
    expect(opened.name).toBe('orders.json')
    expect(opened.path).toBe(join(project, 'architecture', 'orders.json'))
    expect(opened.revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(opened.text).toBe(textOf(DIAGRAM))
    expect(session.fileRevision).toBe(opened.revision)

    const next = textOf({ ...DIAGRAM, nodes: [...DIAGRAM.nodes, { id: 'db', type: 'database', name: 'DB', props: { replicas: 1, backups: true } }] })
    const saved = await api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: next } })
    expect(saved.status).toBe(200)
    const { revision } = (await saved.json()) as { revision: string }
    expect(revision).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(await readFile(join(project, 'architecture', 'orders.json'), 'utf8')).toBe(next)
    expect(session.fileRevision).toBe(revision)

    // The file changed on disk meanwhile: the save with the old revision is refused, and both stay as they are.
    const onDisk = textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], name: 'Changed elsewhere' }] })
    await writeFile(join(project, 'architecture', 'orders.json'), onDisk)
    const stale = await api('/link/file', { method: 'PUT', secret, body: { revision, text: next } })
    expect(stale.status).toBe(409)
    expect(((await stale.json()) as { error: string }).error).toBe('conflict')
    expect(await readFile(join(project, 'architecture', 'orders.json'), 'utf8')).toBe(onDisk)

    // A malformed ask is refused before the disk is looked at; a well-formed one with the disk's current revision reaches the reader.
    const current = ((await (await api('/link/file', { secret })).json()) as { revision: string }).revision
    for (const [body, status] of [
      [{ revision: 'nonsense', text: next }, 400],
      [{ revision: null, text: next }, 400],
      [{ revision: 'sha256:00' }, 400],
      [{ text: next }, 400],
      ['not an object', 400],
      [{ revision: current, text: '{ not json' }, 400],
      [{ revision: current, text: '{"a":1}' }, 400],
    ] as const) {
      expect((await api('/link/file', { method: 'PUT', secret, body })).status, JSON.stringify(body)).toBe(status)
    }
    expect(await readFile(join(project, 'architecture', 'orders.json'), 'utf8')).toBe(onDisk)
    await writeFile(join(project, 'architecture', 'orders.json'), textOf(DIAGRAM))
  })

  it('shares the open diagram and the waiting suggestion with the page', async () => {
    const { api, pair, session } = await start()
    const { secret } = await pair()
    const shared = await api('/link/open', { method: 'PUT', secret, body: { name: 'orders', diagram: DIAGRAM, selection: { nodes: ['svc'], edges: [] } } })
    expect(shared.status).toBe(200)
    const { revision } = (await shared.json()) as { revision: string }
    expect(session.opened?.revision).toBe(revision)
    expect(await (await api('/link/open', { secret })).json()).toEqual({ revision, suggestion: null })
    expect((await api('/link/open', { method: 'PUT', secret, body: { name: 'orders' } })).status).toBe(400)
    expect((await api('/link/open', { method: 'PUT', secret, body: '{ "' + 'a'.repeat(200) })).status).toBe(400)
  })

  it('refuses a body over the cap, and one that is not JSON', async () => {
    const { api, pair } = await start()
    const { secret } = await pair()
    // The cap itself: a body of exactly its size is read and judged on what it holds, one byte more is refused as too large.
    const exact = '"' + 'a'.repeat(MAX_LINK_BODY_BYTES - 2) + '"'
    expect(Buffer.byteLength(exact)).toBe(MAX_LINK_BODY_BYTES)
    expect((await api('/link/open', { method: 'PUT', secret, body: exact })).status).toBe(400)
    expect((await api('/link/open', { method: 'PUT', secret, body: exact + ' ' })).status).toBe(413)
    expect((await api('/link/open', { method: 'PUT', secret, body: '{ nope' })).status).toBe(400)
    expect((await api('/link/open', { method: 'PUT', secret, body: [] })).status).toBe(400)
    // Nested deeper than the shape allows, under the byte cap.
    let nested: unknown = {}
    for (let at = 0; at < 70; at++) nested = { a: nested }
    expect((await api('/link/open', { method: 'PUT', secret, body: nested })).status).toBe(400)
  })

  it('saves a diagram file larger than one string may be, since the file is one string on the way in', async () => {
    const { api, pair } = await start()
    const { secret } = await pair()
    const { revision } = (await (await api('/link/file', { secret })).json()) as { revision: string }
    // Two long notes make a file well over the 100,000-character limit of one string, each within it.
    const large = textOf({
      ...DIAGRAM,
      nodes: [...DIAGRAM.nodes.map((node) => ({ ...node, notes: 'n'.repeat(60_000) })), { id: 'db', type: 'database', name: 'DB', props: { replicas: 1, backups: true }, notes: 'd'.repeat(60_000) }],
    })
    expect(large.length).toBeGreaterThan(100_000)
    const saved = await api('/link/file', { method: 'PUT', secret, body: { revision, text: large } })
    expect(saved.status).toBe(200)
    expect(await readFile(join(project, 'architecture', 'orders.json'), 'utf8')).toBe(large)
    await writeFile(join(project, 'architecture', 'orders.json'), textOf(DIAGRAM))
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

  it('ends at once when the page stops it: nothing is served or answered afterwards', async () => {
    const { api, pair, session, server } = await start()
    const { secret } = await pair()
    const stopped = await api('/link/stop', { method: 'POST', secret, body: {} })
    expect(stopped.status).toBe(200)
    expect(session.stopped).toBe(true)
    await server.closed
    await expect(api('/')).rejects.toThrow()
  })

  it('ends at once when the agent stops the session, closing the sockets', async () => {
    const { api, pair, session, server } = await start()
    await pair()
    session.stop()
    await server.closed
    await expect(api('/link/file')).rejects.toThrow()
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

  it('survives a stop that lands while a save is in flight, and leaves the file whole', async () => {
    const { api, pair, session, server } = await start()
    const { secret } = await pair()
    const opened = (await (await api('/link/file', { secret })).json()) as { revision: string }
    const saving = api('/link/file', { method: 'PUT', secret, body: { revision: opened.revision, text: textOf({ ...DIAGRAM, nodes: [{ ...DIAGRAM.nodes[0], notes: 'n'.repeat(4_000_000) }] }) } }).catch(() => 'gone')
    session.stop()
    await server.closed
    expect(await saving).toBeDefined()
    // Either as it was or as the save would have it, never half of either.
    const onDisk = JSON.parse(await readFile(join(project, 'architecture', 'orders.json'), 'utf8')) as { nodes: { notes?: string }[] }
    expect(onDisk.nodes[0]?.notes === undefined || onDisk.nodes[0]?.notes.length === 4_000_000).toBe(true)
    expect(await temporaryFiles()).toEqual([])
  })

  it('listens on 127.0.0.1 only, and serves no more connections than the cap', async () => {
    const { port, api } = await start()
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
    // With room again, a request goes through.
    expect((await api('/')).status).toBe(200)
  })
})
