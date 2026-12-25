import { expect, it } from 'vitest'
import { GUIDES, findGuides, guideAddress } from './guides.ts'

const documents = import.meta.glob<string>(['../../README.md', '../../docs/*.md'], { eager: true, query: '?raw', import: 'default' })

/** The anchor GitHub gives a heading. */
const anchorOf = (heading: string): string =>
  heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-')

it.each(GUIDES.map((guide) => [guide.path] as const))('leads to a file and a heading that exist: %s', (path) => {
  const [file = '', anchor] = path.split('#')
  const text = documents[`../../${file}`]
  if (text === undefined) throw new Error(`There is no ${file}`)
  if (anchor === undefined) return
  const headings = [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading = '']) => anchorOf(heading))
  expect(headings).toContain(anchor)
})

it('finds a guide by its title and by other words, whatever their case and order', () => {
  expect(findGuides('  ')).toEqual(GUIDES)
  expect(findGuides('INVENTORY').map(({ path }) => path)).toEqual(['docs/resource-inventory.md'])
  expect(findGuides('assistant mcp').map(({ path }) => path)).toEqual(['docs/cli.md#mcp-server'])
  expect(findGuides('nothing like this')).toEqual([])
})

it('opens guides in the project’s repository', () => {
  for (const guide of GUIDES) expect(guideAddress(guide)).toMatch(/^https:\/\/github\.com\/sruja-ai\/sruja\/blob\/main\/(README|docs\/[a-z-]+)\.md/)
})

it.each([
  ['CI failure', 'docs/retry-walkthrough.md'],
  ['checkout retries', 'docs/retry-walkthrough.md'],
  ['storage full', 'docs/guide.md#recover-an-edit'],
  ['publish conflict', 'docs/guide.md#recover-an-edit'],
  ['linked folder', 'docs/guide.md#browse-a-local-project'],
  ['team approval', 'docs/team-links.md#version-review'],
])('finds the task guide for %s', (query, path) => {
  expect(findGuides(query).map((guide) => guide.path)).toContain(path)
})
