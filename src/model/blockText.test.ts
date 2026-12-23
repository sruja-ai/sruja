import { describe, expect, it } from 'vitest'
import { blockHeight, blockLines, startSizeOf, startWidth } from './blockText.ts'
import { core } from '../packs/core/manifest.ts'
import { textWidth } from './text.ts'

describe('blockLines', () => {
  it('gives a short name one line, and a summary that fits one line under it', () => {
    expect(blockLines('Orders API', '3 instances · stateless', 240)).toEqual({ name: ['Orders API'], summary: ['3 instances · stateless'] })
  })

  it('wraps a summary rather than cut it short when the block is narrower than it', () => {
    // The smallest block is not wide enough for a service's usual summary.
    expect(blockLines('Orders API', '3 instances · stateless', 200).summary).toEqual(['3 instances', 'stateless'])
  })

  it('wraps a long name onto more lines, each as wide as the block has room for', () => {
    const lines = blockLines('Notification service with retries and dead letters', '', 200)

    expect(lines.name.length).toBeGreaterThan(1)
    expect(lines.name.every((line) => textWidth(line, 13) <= 200 - 66)).toBe(true)
  })

  it('gives a name at most three lines, and a summary at most three, the last ending with an ellipsis', () => {
    const long = 'A summary that goes on for far longer than any block has room for, on and on and on'

    expect(blockLines('A name that goes on and on and on and on and on and on', '', 140).name).toHaveLength(3)
    expect(blockLines('DB', long, 140).summary).toHaveLength(3)
    expect(blockLines('DB', long, 140).summary.at(-1)).toMatch(/…$/)
  })
})

describe('blockHeight', () => {
  it('is never less than the smallest block, however few the lines', () => {
    expect(blockHeight(blockLines('DB', '', 200))).toBe(64)
  })

  it('grows with the lines, so that every one of them has room', () => {
    const one = blockHeight(blockLines('DB', '1 replica', 200))
    const three = blockHeight(blockLines('Database', '1 replica · nightly backups · encrypted', 140))

    expect(three).toBeGreaterThan(one)
    expect(three).toBeGreaterThanOrEqual(31 + 15 * 3)
  })
})

describe('startWidth', () => {
  it('is wide enough for a long name on one line, and never wider than the widest', () => {
    const cases: [name: string, summary: string][] = [
      ['DB', ''],
      ['Storage Transfer Service', 'nightly'],
      ['Orders API', '3 instances · stateless'],
    ]
    for (const [name, summary] of cases) {
      const width = startWidth(name, summary)

      expect(width).toBeGreaterThanOrEqual(200)
      expect(width).toBeLessThanOrEqual(320)
      expect(blockLines(name, summary, width)).toEqual({ name: [name], summary: summary === '' ? [] : [summary] })
    }
    // Past the widest, a name wraps instead.
    const longest = 'A block whose name goes on for longer than any block is allowed to be wide'
    expect(startWidth(longest, '')).toBe(320)
    expect(blockLines(longest, '', 320).name.length).toBeGreaterThan(1)
  })
})

describe('startSizeOf', () => {
  it('gives a new block room for its name and for the line under it', () => {
    const size = startSizeOf({ nodes: [], edges: [] } as never, [core], 'service')
    const lines = blockLines('Service', '1 instance (default) · stateless (default)', size.w)

    expect(size).toEqual({ w: startWidth('Service', '1 instance (default) · stateless (default)'), h: blockHeight(lines) })
  })
})
