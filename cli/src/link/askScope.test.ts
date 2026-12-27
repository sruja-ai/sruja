import { describe, expect, it, vi } from 'vitest'
import { nodeRegistry } from '../packs.ts'
import { AskTurns } from './ask.ts'
import { type AskReply, type AskClient } from './askClient.ts'
import { createLinkSession } from './session.ts'

function fixture() {
  const session = createLinkSession({ file: '/example/messaging.json' })
  const selection = { nodes: [], edges: ['send'] }
  const diagram = {
    version: 1,
    nodes: ['phone', 'api'].map(id => ({ id, name: id, type: 'service', props: {} })),
    edges: [{ id: 'send', from: 'phone', to: 'api', props: { retries: 3 },
      evidence: { retries: { origin: 'human', certainty: 'assumed', reviewHistory: [
        { state: 'assumed', count: 3, by: 'Sam', at: '2026-12-01', note: 'Private experiment' },
      ] } } }],
  }
  const share = () => session.share({ name: 'Messaging', diagram, selection })
  const result = share()
  if (!result.ok) throw Error('fixture was rejected')
  let resolve!: (answer: AskReply) => void
  const promise = new Promise<AskReply>(done => { resolve = done })
  const run = vi.fn<AskClient['run']>(() => ({ reply: promise, cancel: vi.fn() }))
  const turns = new AskTurns({ session, registry: nodeRegistry(), ask: { name: 'Test', access: 'No files', run, close() {} } })
  const request = { requestId: 'turn-1', baseRevision: result.revision, selection, question: 'Can the phone retry?' }
  return { turns, session, resolve, share, request, run }
}

describe('Ask and the active drawing', () => {
  it.each([true, false])('drops a late reply after switching away, even when the same file returns (%s)', async back => {
    const { turns, session, resolve, share, request } = fixture()
    try {
      expect(await turns.start(request)).toMatchObject({ ok: true })
      session.unshare()
      if (back) share()
      resolve({ kind: 'answer', answer: 'Reply from the old view' })
      await new Promise(done => setTimeout(done, 0))
      expect(turns.current?.answer).toBeFalsy()
      expect(turns.current?.state).not.toBe('answered')
    } finally { turns.close() }
  })

  it('does not start a provider turn for an ID outside the captured selection', async () => {
    const { turns, run, request } = fixture()
    try {
      expect(await turns.start({ ...request, selection: { nodes: ['phone'], edges: [] } })).toMatchObject({ ok: false })
      expect(run).not.toHaveBeenCalled()
    } finally { turns.close() }
  })

  it('tells the provider when retries are assumed without disclosing investigation notes', async () => {
    const { turns, run, request, resolve } = fixture()
    try {
      expect(await turns.start(request)).toMatchObject({ ok: true })
      const prompt = run.mock.calls[0]![0].prompt
      expect(prompt).toContain('assumed')
      expect(prompt).not.toContain('Private experiment')
      resolve({ kind: 'answer', answer: 'Check the contract.' })
    } finally { turns.close() }
  })
})

