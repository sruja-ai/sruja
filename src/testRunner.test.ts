import { describe, expect, it } from 'vitest'

/*
 * Another copy of the project can sit inside this one: a working tree of another branch, kept under `.claude/worktrees`
 * or `.worktrees`. Its tests are not this checkout's, and run along with ours they made the suite look three times its
 * size and fail for another branch's work. A clean checkout holds no such copy, so no test can watch the runner skip
 * one; the runner's own settings are read instead.
 */
const [config] = Object.values(import.meta.glob<string>('../vite.config.ts', { eager: true, query: '?raw', import: 'default' }))

describe('the test runner\u2019s own settings', () => {
  it('leave out the tests of a copy of the project kept inside this one', () => {
    const leftOut = config?.match(/exclude:\s*\[([^\]]*)\]/)?.[1] ?? ''
    expect(leftOut).toMatch(/'\*\*\/\.claude\/\*\*'/)
    expect(leftOut).toMatch(/'\*\*\/\.worktrees\/\*\*'/)
    // The runner's own list is kept: its node_modules and build output stay out too.
    expect(leftOut).toMatch(/\.\.\.configDefaults\.exclude/)
  })
})
