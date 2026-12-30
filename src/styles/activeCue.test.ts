import { describe, expect, it } from 'vitest'

// The sheets as text, read at build time, the way system.test.ts reads them.
const sheets = import.meta.glob<string>(['./*.css'], { eager: true, query: '?raw', import: 'default' })

/** What one rule sets, as the text between its braces; empty where the sheet has no such rule. */
function declarationsOf(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? ''
}

describe('the lens group of the top bar', () => {
  it('leaves All systems the colour and weight of its neighbouring links, so the Questions count is the one active cue', () => {
    const body = declarationsOf(sheets['./app-bar.css']!, '.lens-switch .all-systems-link')

    expect(body).not.toMatch(/(^|;)\s*color\s*:/)
    expect(body).not.toMatch(/(^|;)\s*font-weight\s*:/)
    expect(body).toMatch(/white-space:\s*nowrap/)
  })
})
