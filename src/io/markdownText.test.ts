import { expect, it } from 'vitest'
import { escapeMarkdownWords, markdownHref } from './markdownText.ts'

it('keeps an address from starting a link of its own, and leaves an ordinary one as it is', () => {
  expect(markdownHref('https://a.example/x[click](javascript:alert(1))')).toBe('https://a.example/x%5Bclick%5D%28javascript:alert%281%29%29')
  expect(markdownHref('https://a.example/some_page?q=a*b#part')).toBe('https://a.example/some_page?q=a*b#part')
})

it('shows words as they were typed, on one line', () => {
  expect(escapeMarkdownWords('[me](x)\n# Two')).toBe('\\[me\\](x) \\# Two')
})
