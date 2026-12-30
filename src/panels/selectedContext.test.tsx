import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setOrigin } from '../state/teamLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { PrivateContext } from './PrivateContext.tsx'
import { selectedContext, shareOnce } from './selectedContext.ts'

const key = 'K'.repeat(43)
const local = model([
  { ...node('internal', 'service', { password: key }), name: 'API', notes: 'Private' },
  { ...node('storage', 'database'), name: 'Orders' },
  node('omitted', 'service'), node(key, 'service'), node('https://example.org', 'service'),
], [{ ...edge('internal', 'storage', { interaction: 'writes' }), label: 'Secret' }, edge('storage', 'omitted')])
local.decisions = [
  { id: 'd', target: 'internal', statement: 'Use one region.', status: 'accepted', link: 'https://example.org', context: 'Private' },
  { id: 'old', target: 'internal', statement: 'Old', status: 'superseded' },
  { id: 'blocked', target: 'internal', statement: 'See #k=' + key, status: 'accepted' },
]
const snapshot = { id: 'local', model: local }
const selection = { blocks: new Set(['internal', 'storage', key, 'https://example.org']), decisions: new Set(['d', 'old', 'blocked']), connections: true }
const text = selectedContext(local, selection)
const registerTool = vi.fn(async (_tool: { execute(input: unknown): Promise<object> }) => {})
const writeText = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) })
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }))
  vi.stubGlobal('document', { modelContext: { registerTool } })
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  useDiagram.setState({ model: local })
  useDiagrams.setState({ id: snapshot.id })
})
afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('starts empty and never registers or copies on open', () => {
  const html = renderToStaticMarkup(<PrivateContext snapshot={snapshot} close={vi.fn()} />)
  expect(html).toContain('Exact preview')
  expect(html).not.toMatch(/checked|https:|Private|KKKK|Secret|Old/)
  expect(html).toContain('Copy for Claude or Codex')
  expect(registerTool).not.toHaveBeenCalled()
  expect(writeText).not.toHaveBeenCalled()
})

it('only projects selected safe fields with local aliases and optional interaction types', () => {
  expect(JSON.parse(text)).toEqual({
    trust: expect.stringContaining('untrusted'),
    blocks: [{ alias: 'B1', name: 'API', type: 'service' }, { alias: 'B2', name: 'Orders', type: 'database' }],
    decisions: ['Use one region.'],
    connections: [{ from: 'B1', to: 'B2', interaction: 'writes' }],
  })
  expect(JSON.parse(selectedContext(local, { ...selection, connections: false }))).not.toHaveProperty('connections')
  expect(selectedContext(local, { blocks: new Set(), decisions: new Set(), connections: true })).toBe('')
})

it('returns exactly the preview on one successful call even with concurrent readers', async () => {
  const controller = new AbortController()
  await shareOnce({ registerTool }, snapshot, text, controller, vi.fn())
  const reader = registerTool.mock.calls[0]![0]
  expect(await reader.execute({ id: 'omitted' })).toHaveProperty('error')
  expect(await Promise.all([reader.execute({}), reader.execute({})])).toEqual([JSON.parse(text), { error: 'Access ended' }])
  expect(controller.signal.aborted).toBe(true)
})

it.each(['edit', 'switch', 'unload', 'timeout', 'cancel'])('revokes retained browser callbacks on %s', async reason => {
  const controller = new AbortController()
  await shareOnce({ registerTool }, snapshot, text, controller, vi.fn())
  const reader = registerTool.mock.calls[0]![0]
  if (reason === 'edit') useDiagram.setState({ model: { ...local } })
  if (reason === 'switch') useDiagrams.setState({ id: 'another' })
  if (reason === 'unload') window.dispatchEvent(new Event('pagehide'))
  if (reason === 'timeout') vi.advanceTimersByTime(60_000)
  if (reason === 'cancel') controller.abort()
  expect(controller.signal.aborted).toBe(true)
  expect(await reader.execute({})).toEqual({ error: 'Access ended' })
})

it('revokes access on publication and refuses to preview or register a known team diagram', async () => {
  const controller = new AbortController()
  await shareOnce({ registerTool }, snapshot, text, controller, vi.fn())
  setOrigin(snapshot.id, { share: 'abcdefghijklmnop', version: 1 })
  expect(controller.signal.aborted).toBe(true)
  const html = renderToStaticMarkup(<PrivateContext snapshot={snapshot} close={vi.fn()} />)
  expect(html).toContain('access policy')
  expect(html).not.toMatch(/API|Copy for Claude|Exact preview/)
  await shareOnce({ registerTool }, snapshot, text, new AbortController(), vi.fn())
  expect(registerTool).toHaveBeenCalledTimes(1)
})

it('refuses a saved team proposal even without a local team link', () => {
  const copy = { ...local, teamContext: true }
  useDiagram.setState({ model: copy })
  const html = renderToStaticMarkup(<PrivateContext snapshot={{ ...snapshot, model: copy }} close={vi.fn()} />)
  expect(html).toContain('Team diagrams require')
  expect(html).not.toContain('Copy for Claude or Codex')
})
