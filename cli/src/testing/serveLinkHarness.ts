import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, vi } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { projectRoot } from '../mcp/paths.ts'
import type { Registry } from '../../../src/packs/registry.ts'
import type { EditorFiles } from '../link/editorFiles.ts'
import { linkedFileIn } from '../link/linkedFile.ts'
import { createLinkSession } from '../link/session.ts'
import { serveLink } from '../link/serveLink.ts'
import type { LinkServer } from '../link/serveLink.ts'
import type { AskClient } from '../link/askClient.ts'

/*
 * What a test of the local link server needs: a page and its files as the packager lists them, a
 * project with one diagram file, and a way to start a link on it and ask it things. Each test
 * file that uses it gets a project of its own, and every server it started is closed at the end.
 */

export const PAGE = '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><script>window.ok = 1</script><script type="module" src="./assets/app.js"></script></head><body></body></html>'
export const DIAGRAM = { version: 1, nodes: [{ id: 'svc', type: 'service', name: 'Orders', props: { instances: 1 } }], edges: [] }
export const textOf = (diagram: unknown) => `${JSON.stringify(diagram, null, 2)}\n`

export const editorOf = (files: Record<string, string>): EditorFiles => ({
  files: new Map(Object.entries(files).map(([path, text]) => [path, { bytes: Buffer.from(text), type: path.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' }])),
  page: files['index.html']!,
  policy: "default-src 'self'; script-src 'self' 'unsafe-eval' 'sha256-abc'; frame-ancestors 'none'",
})

/** One request sent raw, so the Host and Origin can be whatever a browser or another site would send. */
export function raw(port: number, method: string, path: string, headers: Record<string, string>, body?: string, setHost = true): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; text: string }> {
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

export type StartedLink = {
  server: LinkServer
  session: ReturnType<typeof createLinkSession>
  onUnpaired: ReturnType<typeof vi.fn>
  /** Asks the link as the page does, with a secret unless told to send none. */
  api: (path: string, init?: { method?: string; body?: unknown; secret?: string | null; headers?: Record<string, string> }) => Promise<Response>
  /** Pairs with the link's code, and gives the secret. */
  pair: () => Promise<{ status: number; secret: string }>
  code: string
  port: number
}

/** Call inside a describe: makes the project before its first test, and closes what it started after the last. */
export function linkTestBed() {
  const servers: LinkServer[] = []
  let project = ''
  let base = ''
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
  const temporaryFiles = async () => (await readdir(join(project, 'architecture'))).filter((name) => name.startsWith('.'))

  async function start(editor = editorOf({ 'index.html': PAGE, 'assets/app.js': 'console.log(1)' }), options: { registry?: Registry; ask?: AskClient } = {}): Promise<StartedLink> {
    const roots = [await projectRoot(project)]
    const session = createLinkSession({ file: join(project, 'architecture', 'orders.json') })
    const onUnpaired = vi.fn()
    const server = await serveLink({
      session,
      file: await linkedFileIn(join(project, 'architecture', 'orders.json'), roots),
      roots,
      editor,
      registry: options.registry ?? nodeRegistry(),
      onUnpaired,
      ...(options.ask === undefined ? {} : { ask: options.ask }),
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

  return { project: () => project, base: () => base, temporaryFiles, start }
}
