import { describe, expect, it } from 'vitest'
import { edge, node } from '../testing/fixtures.ts'
import { clipboardText, clipboardToPaste, readClipboard } from './systemClipboard.ts'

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
})
