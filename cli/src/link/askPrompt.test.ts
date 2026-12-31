import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { askClientStub } from '../testing/askClientStub.ts'
import { AskTurns } from './ask.ts'
import { askPromptOf } from './askPrompt.ts'
import { createLinkSession } from './session.ts'
import type { AskInput } from './session.ts'

/*
 * The prompt of one Ask on the shipped "Reporting reroute" example, whose Reporting → Payments DB
 * connection contradicts bound decision d1. The client is told the binding beside the decision's
 * own words, so a reroute it proposes can satisfy what the team decided and not only restate it.
 * The example is read as the page shares it: the file's JSON, which is what the link holds.
 */

const FILE = '/work/project/architecture/reporting-reroute.json'
const EXAMPLE = new URL('../../../docs/examples/reporting-reroute.json', import.meta.url)
const QUESTION = 'How can Reporting get payment totals without reading this database?'
const SELECTION = { nodes: [], edges: ['e-reporting-reads'] }
const BINDING = '"violated":[{"decisionId":"d1","databaseId":"db-payments","serviceId":"svc-payments","callerId":"svc-reporting","connectionId":"e-reporting-reads"}]'
const STATEMENT = '"statement":"Only Payments may directly access Payments DB"'

/** The shipped example as the page shares it: the file's JSON, which is what the link holds. */
const example = async (): Promise<Record<string, unknown>> => JSON.parse(await readFile(EXAMPLE, 'utf8'))

/** A session with `diagram` (the example unless given) shared as the page shares it, with the conflicting connection picked. */
async function shared(diagram?: Record<string, unknown>) {
  const link = createLinkSession({ file: FILE })
  const shared = link.share({ name: 'Reporting reroute', diagram: diagram ?? await example(), selection: SELECTION })
  if (!shared.ok) throw new Error('the session refused what the test shared')
  const opened = link.opened
  if (opened === null) throw new Error('nothing is open after a share')
  return { link, opened }
}

describe('the prompt of one Ask', () => {
  it('carries the violated binding beside the decision text it already sends', async () => {
    const { opened } = await shared()
    const prompt = askPromptOf(opened, QUESTION, SELECTION)
    expect(prompt).toContain(BINDING)
    expect(prompt).toContain(STATEMENT)
  })

  it('says what a listed violation is for, so the client proposes a route that does not contradict it', async () => {
    const { opened } = await shared()
    expect(askPromptOf(opened, QUESTION, SELECTION)).toContain('A listed violation says which permitted caller the selected connection contradicts; propose a route that does not.')
  })

  it('is built by the link from the shared drawing for a request that carries the binding', async () => {
    const { link, opened } = await shared()
    const fake = askClientStub('Stub')
    const turns = new AskTurns({ session: link, registry: nodeRegistry(), ask: fake.client })
    try {
      const request: AskInput = {
        requestId: 'ask-1', question: QUESTION, baseRevision: opened.revision, selection: SELECTION,
        violated: [{ decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-reporting', connectionId: 'e-reporting-reads' }],
      }
      expect(await turns.start(request)).toEqual({ ok: true, requestId: 'ask-1' })
      const { prompt } = fake.runs[0]!.request
      expect(prompt).toContain(BINDING)
      expect(prompt).toContain(STATEMENT)
    } finally {
      turns.close()
    }
  })

  it('names the binding from the shared drawing, whatever copy the request carries', async () => {
    const { link, opened } = await shared()
    const fake = askClientStub('Stub')
    const turns = new AskTurns({ session: link, registry: nodeRegistry(), ask: fake.client })
    try {
      // The page's copy is inert on the command side: a wrong one, an empty one and none at all give the link's own reading.
      const copies: Record<string, unknown>[] = [
        { violated: [{ decisionId: 'd-other', databaseId: 'db-other', serviceId: 'svc-other', callerId: 'svc-yet-another', connectionId: 'e-other' }] },
        { violated: [] },
        {},
      ]
      for (const [at, copy] of copies.entries()) {
        const requestId = `ask-${at + 1}`
        expect(await turns.start({ requestId, question: QUESTION, baseRevision: opened.revision, selection: SELECTION, ...copy }), JSON.stringify(copy)).toEqual({ ok: true, requestId })
        const { prompt } = fake.runs[at]!.request
        expect(prompt, JSON.stringify(copy)).toContain(BINDING)
        expect(prompt, JSON.stringify(copy)).toContain(STATEMENT)
        expect(prompt, JSON.stringify(copy)).not.toContain('d-other')
        expect(turns.cancel({ requestId }), JSON.stringify(copy)).toBe(true)
      }
      expect(fake.runs).toHaveLength(copies.length)
    } finally {
      turns.close()
    }
  })

  it('carries a contradicted decision\u2019s own words with its ids, whatever block the decision is recorded against', async () => {
    // d1 is recorded against Orders API: neither the database nor an end of the picked connection.
    const diagram = await example()
    diagram.decisions = (diagram.decisions as { id: string; target: string }[]).map((one) => (one.id === 'd1' ? { ...one, target: 'svc-orders' } : one))
    const { opened } = await shared(diagram)
    const prompt = askPromptOf(opened, QUESTION, SELECTION)
    expect(prompt).toContain(BINDING)
    expect(prompt).toContain(STATEMENT)
  })
})
