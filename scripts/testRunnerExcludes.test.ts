import { describe, expect, it } from 'vitest'
import { configDefaults } from 'vitest/config'
import config from '../vite.config.ts'
import { TEST_RUNNER_EXCLUDES } from './testRunnerExcludes.ts'

/*
 * Another copy of the project can sit inside this one: a working tree of another branch, kept under `.claude/worktrees`
 * or `.worktrees`. Its tests are not this checkout's, and run along with ours they made the suite look three times its
 * size and fail for another branch's work. A clean checkout holds no such copy, so no test can watch the runner skip
 * one; the runner's own settings are read instead, as the object they are and not as the text of the file.
 */
describe('what the test runner leaves out', () => {
  it('is the list that leaves out the tests of a copy of the project kept inside this one', () => {
    // The runner is given this list: the same entries, whatever array holds them.
    expect(config.test?.exclude).toEqual(TEST_RUNNER_EXCLUDES)
    expect(TEST_RUNNER_EXCLUDES).toContain('docs/superpowers/**')
    expect(TEST_RUNNER_EXCLUDES).toContain('**/.claude/**')
    expect(TEST_RUNNER_EXCLUDES).toContain('**/.worktrees/**')
    expect(TEST_RUNNER_EXCLUDES).toContain('**/server/**')
    // The built home page (`npm run build:home`) copies site/ into dist-home/ — build output whose copy of the page's
    // tests is not this checkout's either, and which the runner's own `**/dist/**` glob does not match.
    expect(TEST_RUNNER_EXCLUDES).toContain('**/dist-home/**')
  })

  it('and still the runner\u2019s own list, so node_modules and build output stay out too', () => {
    for (const one of configDefaults.exclude) expect(TEST_RUNNER_EXCLUDES).toContain(one)
  })
})
