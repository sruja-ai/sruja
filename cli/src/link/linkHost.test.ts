import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { linkProof } from '../../../src/io/localLink/proof.ts'
import { projectRoot } from '../mcp/paths.ts'
import type { GrantedRoot } from '../mcp/paths.ts'
import { handleMessage } from '../mcp/server.ts'
import { nodeRegistry } from '../packs.ts'
import { DIAGRAM, PAGE, editorOf, linkTestBed, textOf } from '../testing/serveLinkHarness.ts'
import { LAUNCH_WINDOW_MS } from './limits.ts'
import { LinkHost } from './linkHost.ts'

describe('opening the editor when the agent asks', () => {
  const bed = linkTestBed()
  const registry = nodeRegistry()
  const hosts: LinkHost[] = []
  let roots: GrantedRoot[] = []
  const orders = () => join(bed.project(), 'architecture', 'orders.json')
  const other = () => join(bed.project(), 'architecture', 'other.json')

  beforeAll(async () => {
    roots = [await projectRoot(bed.project())]
    await writeFile(other(), textOf(DIAGRAM))
  })
  afterEach(async () => {
    for (const host of hosts.splice(0)) await host.close()
  })

  function start() {
    const launched: URL[] = []
    let time = 1_000_000
    const host = new LinkHost(
      { roots, registry, editor: async () => editorOf({ 'index.html': PAGE }) },
      { launcher: (file) => launched.push(file), now: () => time },
    )
    hosts.push(host)
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const answer = JSON.parse((await handleMessage(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), { roots, registry, linkHost: host }))!) as { result: { content: { text: string }[]; isError?: boolean } }
      return { text: answer.result.content[0]!.text, isError: answer.result.isError === true }
    }
    /** Pairs as the page does, with the address the opened page goes to. */
    const pair = async () => {
      const url = new URL(/url=([^"]+)"/.exec(await readFile(launched.at(-1)!, 'utf8'))![1]!)
      const answer = await fetch(`${url.origin}/link/pair`, { method: 'POST', body: JSON.stringify({ code: url.hash.slice('#link='.length) }) })
      return { url, secret: ((await answer.json()) as { secret: string }).secret }
    }
    return { host, launched, call, pair, pass: (ms: number) => (time += ms) }
  }

  it('opens one page however often it is asked, and tells the agent neither the address nor the code', async () => {
    const { launched, call, pair } = start()
    const first = await call('open_editor', { file: orders() })
    expect(JSON.parse(first.text)).toMatchObject({ state: 'opening' })
    await call('open_editor', { file: orders() })
    const { url } = await pair()
    const linked = await call('open_editor', { file: orders() })
    expect(JSON.parse(linked.text)).toMatchObject({ state: 'open' })
    expect(launched).toHaveLength(1)
    expect(existsSync(launched[0]!)).toBe(false)
    for (const said of [first.text, linked.text]) {
      expect(said).not.toContain('127.0.0.1')
      expect(said).not.toContain(url.port)
      expect(said).not.toContain(url.hash.slice('#link='.length))
    }
  })

  it('says nothing is shared until the page shares it', async () => {
    const { host, call, pair } = start()
    expect((await call('open_diagram')).isError).toBe(true)
    await call('open_editor', { file: orders() })
    await pair()
    expect(JSON.parse((await call('open_diagram')).text)).not.toHaveProperty('diagram')
    host.session!.share({ name: 'orders', diagram: DIAGRAM, selection: { nodes: [], edges: [] } })
    expect(JSON.parse((await call('open_diagram')).text)).toMatchObject({ diagram: DIAGRAM })
  })

  it('refuses another file while a page is open, and opens it once the person stopped', async () => {
    const { host, launched, call, pair } = start()
    await call('open_editor', { file: orders() })
    await pair()
    const refused = await call('open_editor', { file: other() })
    expect(refused).toMatchObject({ isError: true })
    expect(refused.text).toContain('orders.json is open in the editor')
    host.session!.stop()
    expect((await call('open_editor', { file: other() })).isError).toBe(false)
    expect(launched).toHaveLength(2)
  })

  it('opens the same file again after its page was closed', async () => {
    const { host, launched, call, pair } = start()
    await call('open_editor', { file: orders() })
    const { url, secret } = await pair()
    const first = host.session!
    first.share({ name: 'orders', diagram: DIAGRAM, selection: { nodes: [], edges: [] } })
    const leave = (proof: string) => fetch(`${url.origin}/link/leave`, { method: 'POST', body: JSON.stringify({ proof }) })
    expect((await leave('someone else')).status).toBe(401)
    expect(JSON.parse((await call('open_diagram')).text)).toHaveProperty('diagram')
    expect((await leave(await linkProof(secret, 'leaving'))).status).toBe(200)
    // A share that was on its way when the page closed arrives late.
    const late = await fetch(`${url.origin}/link/open`, { method: 'PUT', headers: { authorization: `Bearer ${secret}` }, body: JSON.stringify({ name: 'orders', diagram: DIAGRAM, selection: { nodes: [], edges: [] } }) })
    expect(late.status).toBe(410)
    expect(JSON.parse((await call('open_diagram')).text)).not.toHaveProperty('diagram')

    expect(JSON.parse((await call('open_editor', { file: orders() })).text)).toMatchObject({ state: 'opening' })
    expect(host.session).not.toBe(first)
    expect(host.session!.opened).toBeNull()
    expect(launched).toHaveLength(2)
  })

  it('keeps a silent page that answers again while the next one is being prepared', async () => {
    const { host, launched, call, pair } = start()
    await call('open_editor', { file: orders() })
    await pair()
    const session = host.session!
    let isGone = true
    Object.defineProperty(session, 'pageGone', { get: () => { const answer = isGone; isGone = false; return answer } })
    expect(JSON.parse((await call('open_editor', { file: orders() })).text)).toMatchObject({ state: 'open' })
    expect(host.session).toBe(session)
    expect(session.stopped).toBe(false)
    expect(launched).toHaveLength(1)
  })

  it('stops opening after three times in a row, also when each was stopped', async () => {
    const { host, launched, call, pass } = start()
    for (let i = 0; i < 3; i++) {
      expect((await call('open_editor', { file: orders() })).isError).toBe(false)
      host.session!.stop()
    }
    expect((await call('open_editor', { file: orders() })).text).toContain('several times')
    expect(launched).toHaveLength(3)
    pass(LAUNCH_WINDOW_MS)
    expect((await call('open_editor', { file: orders() })).isError).toBe(false)
  })

  it('opens nothing for a file outside the project, one the editor cannot read, or no file', async () => {
    const { launched, call } = start()
    const broken = join(bed.project(), 'architecture', 'broken.json')
    await writeFile(broken, '{ not json')
    for (const file of [join(bed.base(), 'secret.txt'), broken, '', undefined]) expect(await call('open_editor', { file }), String(file)).toMatchObject({ isError: true })
    expect(launched).toEqual([])
  })
})
