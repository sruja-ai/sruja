import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { MARK, markSvg } from './mark.ts'

it('is the drawing in public/favicon.svg, set inside its own frame', () => {
  const file = readFileSync(resolve(import.meta.dirname, '../../../public/favicon.svg'), 'utf8')
  expect(MARK).toBe(file.slice(file.indexOf('>') + 1, file.lastIndexOf('</svg>')))
  expect(markSvg(10, 20, 30)).toBe(`<svg x="10" y="20" width="30" height="30" viewBox="0 0 64 64">${MARK}</svg>`)
})
