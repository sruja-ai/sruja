import { describe, expect, it, vi } from 'vitest'
import html from '../../index.html?raw'

function open(search: string, framed = false, blocked = false) {
  const replaceState = vi.fn(() => { if (blocked) throw new Error('Blocked') })
  const savedRead = vi.fn()
  const window = Object.assign(new EventTarget(), {
    location: { search, hash: '#sensitive-fragment' }, history: { replaceState },
    localStorage: { getItem: savedRead }, self: true, top: !framed,
    __srujaMcp: undefined as string | null | undefined,
  })
  const appendChild = vi.fn()
  const document = {
    head: { appendChild }, documentElement: {},
    createElement: (tag: string) => ({ tag, dataset: {} }),
  }
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
    new Function('window', 'document', script!)(window, document)
  }
  return { request: window.__srujaMcp, replaceState, savedRead, appendChild }
}

describe('MCP startup', () => {
  it('clears the URL before editor startup, avoids saved preferences and skips measurement', () => {
    const { request, replaceState, savedRead, appendChild } = open('?lang=es&mcp=1&example=x')
    expect(request).toBe('sensitive-fragment')
    expect(replaceState).toHaveBeenCalledWith(null, '', '?mcp=1')
    expect(savedRead).not.toHaveBeenCalled()
    expect(appendChild).toHaveBeenCalledOnce()
    expect(appendChild).toHaveBeenCalledWith(expect.objectContaining({ tag: 'meta', name: 'referrer', content: 'no-referrer' }))
    expect(html).not.toMatch(/<script[^>]+src="https?:/)
  })

  it('refuses a frame and an address the browser could not clear', () => {
    expect(open('?mcp=1', true).request).toBeNull()
    expect(open('?mcp=1', false, true).request).toBeNull()
  })

  it('preserves the usual editor startup', () => {
    const { request, replaceState, savedRead, appendChild } = open('')
    expect(request).toBeUndefined()
    expect(replaceState).not.toHaveBeenCalled()
    expect(savedRead).toHaveBeenCalledWith('sruja')
    expect(appendChild).toHaveBeenCalledWith(expect.objectContaining({ tag: 'script', dataset: expect.objectContaining({ excludeSearch: 'true', excludeHash: 'true' }) }))
  })
})
