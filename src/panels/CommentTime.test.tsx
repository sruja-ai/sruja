import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { CommentTime } from './CommentTime.tsx'

const AT = '2026-12-20T11:59:30.000Z'
const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const EXACT = new Date(AT).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

it('says how long ago, and keeps the exact stamp as the accessible name', () => {
  const html = renderToStaticMarkup(<CommentTime at={AT} relative now={NOW} />)
  expect(html).toContain('just now')
  expect(html).toContain(`aria-label="${EXACT}"`)
  expect(html).toContain(`dateTime="${AT}"`)
})

it('says the exact date and time when nothing was asked to be relative', () => {
  const html = renderToStaticMarkup(<CommentTime at={AT} />)
  expect(html).toContain(`>${EXACT}</time>`)
  expect(html).not.toContain('aria-label')
  expect(html).toContain(`dateTime="${AT}"`)
})