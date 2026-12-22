import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/*
 * The badges smoke serves whichever build `SMOKE_DIST` names, and a caller may name the checkout
 * itself (`SMOKE_DIST=.`). It once removed that folder when it was done, whoever had named it, so
 * a failed run could take uncommitted work with it. It removes nothing now: the build the npm
 * command made stays where it was put, ignored as the other smokes' builds are.
 */

const script = readFileSync(new URL('./smoke-badges.mjs', import.meta.url), 'utf8')
const ignored = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8')

it('removes no folder when it is done, so the one a caller names in SMOKE_DIST stays where it was', () => {
  expect(script).not.toMatch(/\b(?:rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync)\s*\(/)
  expect(script).not.toMatch(/import \{[^}]*\b(?:rm|rmdir|unlink)\b[^}]*\} from 'node:fs(?:\/promises)?'/)
})

it('keeps its own build out of the way as the other smokes keep theirs: dist-badges is ignored', () => {
  expect(ignored.split(/\r?\n/)).toContain('dist-badges')
})
