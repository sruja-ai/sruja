import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { callTool } from './mcp/tools.ts'
import { allowedRoots } from './mcp/paths.ts'
import { nodeRegistry } from './packs.ts'
import { runCli } from './run.ts'

type Edge = { id: string; from: string; to: string; props: Record<string, unknown>; evidence?: unknown }
type Drawing = { nodes: { id: string; type: string; name: string; props: Record<string, unknown> }[]; edges: Edge[]; dismissed: string[] }

let dir: string
let checkout: Drawing

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sruja-retry-bounds-'))
  checkout = JSON.parse(await readFile(resolve(import.meta.dirname, '../../docs/examples/checkout-retries.json'), 'utf8'))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

/** The checkout example with these retry counts on its connections. `undefined` leaves the count out of the file. */
function withRetries(outer: number | undefined, inner: number | undefined, change: (drawing: Drawing) => void = () => {}): Drawing {
  const drawing = structuredClone(checkout)
  for (const [at, retries] of [outer, inner].entries()) {
    if (retries === undefined) delete drawing.edges[at]!.props.retries
    else drawing.edges[at]!.props.retries = retries
  }
  change(drawing)
  return drawing
}

async function diffOf(before: unknown, after: unknown) {
  const paths = [join(dir, 'before.json'), join(dir, 'after.json')] as const
  await writeFile(paths[0], JSON.stringify(before))
  await writeFile(paths[1], JSON.stringify(after))
  const run = async (...flags: string[]) => {
    const out: string[] = []
    const code = await runCli(['diff', '--gate', ...flags, ...paths], { out: (line) => out.push(line), err: (line) => { throw new Error(line) } })
    return { code, text: out.join('\n') }
  }
  const json = await run('--json')
  const text = await run()
  expect(text.code).toBe(json.code)
  return { code: json.code, json: JSON.parse(json.text), text: text.text, paths }
}

const PATH = ['Checkout', 'Orders', 'Payments']
const WORSE = { connection: 'e2', path: PATH, before: 9, after: 12, change: 'increased', unconfirmed: false }
const UNKNOWN = { ...WORSE, after: null, change: 'unknown' }

describe('retry amplification bounds in a diff', () => {
  it('shows the affected path and the increase in text, JSON and MCP, and still passes the gate', async () => {
    const { code, json, text, paths } = await diffOf(withRetries(2, 2), withRetries(2, 3))
    expect(code).toBe(0)
    expect(json).toMatchObject({ retryBounds: [WORSE], addedInvariants: [], unverifiedInvariants: [] })
    expect(text).toContain('Worse · worst-case calls increased from 9 to 12: Checkout → Orders → Payments')
    const context = { roots: await allowedRoots([dir]), registry: nodeRegistry() }
    const mcp = await callTool('review_diff', { beforePath: paths[0], afterPath: paths[1] }, context)
    expect(mcp.structuredContent.retryBounds).toEqual([WORSE])
  })

  it('optionally gates on larger or unknown bounds while allowing repairs', async () => {
    for (const [count, expected] of [[3, 1], [undefined, 1], [2, 0], [0, 0]] as const) {
      const { paths } = await diffOf(withRetries(2, 2), withRetries(2, count))
      const code = await runCli(['diff', '--gate-retry-growth', ...paths], {
        out: () => {}, err: error => { throw new Error(error) },
      })
      expect(code).toBe(expected)
    }
  })

  it('reports an increase that comes from a count higher up the path', async () => {
    expect((await diffOf(withRetries(2, 2), withRetries(3, 2))).json.retryBounds).toEqual([WORSE])
  })

  it.each([
    ['equal', 2, 2],
    ['lower', 2, 1],
    ['resolved', 2, 0],
  ])('reports nothing when the bound is %s', async (_name, outer, inner) => {
    const { code, json, text } = await diffOf(withRetries(2, 2), withRetries(outer, inner))
    expect(code).toBe(0)
    expect(json.retryBounds).toEqual([])
    expect(text).not.toContain('worst-case calls')
  })

  it('leaves a problem the earlier drawing did not have to the new-invariant gate', async () => {
    const { code, json } = await diffOf(withRetries(2, 0), withRetries(2, 2))
    expect(code).toBe(1)
    expect(json.retryBounds).toEqual([])
    expect(json.addedInvariants).toEqual(['core-retry-amplification@e2:violated'])
  })

  it('calls the bound unknown when a count was lost, beside the unverified invariant', async () => {
    const { code, json, text } = await diffOf(withRetries(2, 2), withRetries(2, undefined))
    expect(code).toBe(1)
    expect(json).toMatchObject({ retryBounds: [UNKNOWN], unverifiedInvariants: ['core-retry-amplification@e2:unverified'] })
    expect(text).toContain('Can no longer verify · worst-case calls changed from 9 to unknown, a retry count is no longer recorded: Checkout → Orders → Payments')
  })

  it('does not present a number that reads a lost count as 0, even when the invariant remains', async () => {
    // Read as 0, the lost count would make this 8 calls, which looks like an improvement on 9.
    const { code, json } = await diffOf(withRetries(2, 2), withRetries(undefined, 7, (drawing) => { drawing.edges[1]!.props.timeoutMs = 100 }))
    expect(code).toBe(0)
    expect(json.retryBounds).toEqual([UNKNOWN])
  })

  it('says when the larger bound rests on a value nobody confirmed', async () => {
    const guessed = withRetries(2, 3, (drawing) => {
      drawing.edges[1]!.evidence = { retries: { origin: 'inferred' } }
    })
    const { json, text } = await diffOf(withRetries(2, 2), guessed)
    expect(json.retryBounds).toEqual([{ ...WORSE, unconfirmed: true }])
    expect(text).toContain('(rests on an unconfirmed value)')
  })

  it('keeps an unchanged blocker through an ID-only import', async () => {
    const renamed = withRetries(2, 2, (drawing) => { drawing.edges[1]!.id = 'new' })
    const { code, json, text } = await diffOf(checkout, renamed)
    expect(code).toBe(0)
    expect(json).toMatchObject({ lines: ['Orders → Payments: ID e2 → new'], addedInvariants: [], retryBounds: [], settled: [], added: [] })
    expect(text).toContain('Orders → Payments: ID e2 → new')
    expect(text).not.toContain('new invariant:')
    expect((await diffOf(withRetries(2, 0), renamed)).code).toBe(1)
  })

  it('does not guess which parallel connection was renamed', async () => {
    const parallel = withRetries(2, 2, (drawing) => {
      drawing.edges[1]!.id = 'new'
      drawing.edges.push({ ...drawing.edges[1]!, id: 'other' })
    })
    expect((await diffOf(checkout, parallel)).json.addedInvariants).toContain('core-retry-amplification@new:violated')
  })

  it('recognizes a connection that an import renumbered', async () => {
    const renumbered = withRetries(2, 3, (drawing) => { drawing.edges[1]!.id = 'new2' })
    expect((await diffOf(checkout, renumbered)).json).toMatchObject({ addedInvariants: [], retryBounds: [{ ...WORSE, connection: 'new2' }] })
  })

  it('follows a connection that kept its id and moved to another block', async () => {
    const moved = withRetries(2, 3, (drawing) => {
      drawing.nodes.push({ id: 's4', type: 'service', name: 'Refunds', props: { instances: 2 } })
      drawing.edges[1]!.to = 's4'
    })
    expect((await diffOf(checkout, moved)).json.addedInvariants).toContain('core-retry-amplification@e2:violated')
    expect((await diffOf(withRetries(2, 2), moved)).json.retryBounds).toEqual([{ ...WORSE, path: ['Checkout', 'Orders', 'Refunds'] }])
  })

  it('names the blocks on the path whose connections do not retry', async () => {
    const longer = (retries: number) => withRetries(2, retries, (drawing) => {
      drawing.nodes.push({ id: 's4', type: 'service', name: 'Router', props: { instances: 2 } })
      drawing.edges[0]!.to = 's4'
      drawing.edges.push({ id: 'e3', from: 's4', to: 's2', props: { call: 'sync', retries: 0 } })
    })
    expect((await diffOf(longer(2), longer(3))).json.retryBounds).toEqual([{ ...WORSE, path: ['Checkout', 'Router', 'Orders', 'Payments'] }])
  })

  it('still reports an increase when the question was dismissed', async () => {
    const dismiss = (drawing: Drawing) => { drawing.dismissed = ['core-retry-amplification:e2'] }
    expect((await diffOf(withRetries(2, 2, dismiss), withRetries(2, 3, dismiss))).json.retryBounds).toEqual([WORSE])
  })

  it('names the diagram when a file holds several', async () => {
    const bundle = (inner: number) => ({ diagrams: [{ name: 'Pay', model: withRetries(2, inner) }, { name: 'Same', model: withRetries(2, 2) }] })
    const { json, text } = await diffOf(bundle(2), bundle(3))
    expect(json.retryBounds).toEqual([{ diagram: 'Pay', ...WORSE }])
    expect(text).toContain('"Pay": Worse · worst-case calls increased from 9 to 12')
  })
})
