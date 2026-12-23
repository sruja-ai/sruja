import { afterEach, describe, expect, it, vi } from 'vitest'
import { edge, node } from '../testing/fixtures.ts'
import { clipboardText, clipboardToPaste, copyText, readClipboard } from './systemClipboard.ts'

const clip = {
  nodes: [node('svc1', 'service', { instances: 2 })],
  edges: [edge('svc1', 'db1', { call: 'async' })],
  layout: { svc1: { x: 0, y: 0, w: 200, h: 64 } },
}

describe('the system clipboard', () => {
  it('carries what was copied as text, and gives it back the same', () => {
    expect(readClipboard(clipboardText(clip))).toEqual(clip)
  })

  it('carries which diagram a block opens, when it is a word', () => {
    const linked = { ...clip, nodes: [{ ...node('svc1', 'service', { instances: 2 }), opens: 'dk2j4' }] }
    expect(readClipboard(clipboardText(linked))).toEqual(linked)

    const standIn = { ...clip, nodes: [{ ...node('svc1', 'service', { instances: 2 }), standIn: true }] }
    expect(readClipboard(clipboardText(standIn))).toEqual(standIn)

    const edited = JSON.stringify({ app: 'sruja:blocks', version: 1, nodes: [{ ...node('svc2', 'service'), opens: 7, standIn: 'yes' }], edges: [], layout: {} })
    expect(readClipboard(edited)?.nodes).toEqual([node('svc2', 'service')])
  })

  it('carries the outside links of blocks and connections, and leaves out one that is not safe to open', () => {
    const link = { url: 'https://tracker.internal/t/42', label: 'Plan' }
    const text = JSON.stringify({
      app: 'sruja:blocks',
      version: 1,
      nodes: [{ id: 'a', type: 'service', externalLinks: [link, { url: 'javascript:alert(1)' }] }, { id: 'b', type: 'service', externalLinks: 'no' }],
      edges: [{ id: 'e', from: 'a', to: 'b', externalLinks: [link] }],
      layout: {},
    })
    const read = readClipboard(text)
    expect(read?.nodes.map((one) => one.externalLinks)).toEqual([[link], undefined])
    expect(read?.edges[0]?.externalLinks).toEqual([link])
  })

  it('holds nothing of ours when the text is something else', () => {
    expect(readClipboard('Orders API')).toBeNull()
    expect(readClipboard('{"nodes":[]}')).toBeNull()
    expect(readClipboard('not json')).toBeNull()
    expect(readClipboard(JSON.stringify({ app: 'sruja:blocks', version: 2, nodes: [], edges: [] }))).toBeNull()
  })

  it('keeps only what is well formed from text that was edited by hand', () => {
    const edited = JSON.stringify({
      app: 'sruja:blocks',
      version: 1,
      nodes: [node('svc1', 'service'), { id: 7 }, { id: 'x', type: 'service' }, 'junk'],
      edges: [edge('svc1', 'x'), { id: 'e', from: 'svc1' }, null],
      layout: { svc1: { x: 1, y: 2, w: 3 }, x: 'nope' },
    })

    expect(readClipboard(edited)).toEqual({
      nodes: [node('svc1', 'service'), { id: 'x', type: 'service', name: 'x', props: {} }],
      edges: [edge('svc1', 'x')],
      layout: {},
    })
  })

  it('pastes what the system clipboard holds when it is ours, and otherwise what was copied in the tab', () => {
    const copiedInTab = { text: clipboardText(clip), reachedSystem: false }

    expect(clipboardToPaste(null, copiedInTab)).toEqual(clip)
    // Something else was copied afterwards, but only inside this tab.
    expect(clipboardToPaste('Orders API', copiedInTab)).toEqual(clip)
  })

  it('has nothing to paste when the tab copy is known to have reached the system clipboard, and the system holds something else', () => {
    expect(clipboardToPaste('Orders API', { text: clipboardText(clip), reachedSystem: true })).toBeNull()
    expect(clipboardToPaste(null, null)).toBeNull()
  })

  it('gives blocks from a hand-edited clipboard a name, so they can be shown', () => {
    const bare = JSON.stringify({ app: 'sruja:blocks', version: 1, nodes: [{ id: 'x', type: 'service', name: 'X' }], edges: [] })

    expect(readClipboard(bare)?.nodes[0]).toEqual({ id: 'x', type: 'service', name: 'X', props: {} })
  })

  describe('copying plain text (Safari fallback)', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('uses navigator.clipboard.writeText when available', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal('navigator', { clipboard: { writeText } })

      expect(await copyText('graph LR')).toBe(true)
      expect(writeText).toHaveBeenCalledWith('graph LR')
    })

    it('falls back to execCommand when clipboard.writeText is absent or refused', async () => {
      vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('not allowed')) } })
      const area = { value: '', style: {} as Record<string, string>, setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn() }
      const execCommand = vi.fn().mockReturnValue(true)
      vi.stubGlobal('document', {
        body: { appendChild: vi.fn() },
        createElement: () => area,
        execCommand,
      })

      expect(await copyText('https://sruja-ai.github.io/#s=abc')).toBe(true)
      expect(area.value).toBe('https://sruja-ai.github.io/#s=abc')
      expect(execCommand).toHaveBeenCalledWith('copy')
      expect(area.remove).toHaveBeenCalledOnce()
    })

    it('returns false without throwing when neither clipboard API nor document is available', async () => {
      vi.stubGlobal('navigator', {})
      vi.stubGlobal('document', undefined)

      expect(await copyText('hello')).toBe(false)
    })
  })
})
