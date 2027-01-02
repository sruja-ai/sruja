import { configDefaults } from 'vitest/config'

/**
 * What the test runner leaves out, beside its own list. Another copy of the project can sit inside this one — a
 * working tree of another branch, kept under `.claude/worktrees` or `.worktrees` — and its tests are not this
 * checkout's: run along with ours, they made the suite look three times the size it is, and fail for another
 * branch's work. Ignored prototypes in docs/superpowers can also contain copies of tests.
 * The share service under `server/` has its own test run (`cd server && bun run test`).
 *
 * It is a module of its own so that a test can read the list as the runner is given it, not as text in the config.
 */
export const TEST_RUNNER_EXCLUDES: string[] = ['docs/superpowers/**', '**/.claude/**', '**/.worktrees/**', '**/server/**', ...configDefaults.exclude]
