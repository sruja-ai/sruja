import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { HelpSheet } from './HelpSheet.tsx'
import { GUIDES } from './guides.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...panelReactHooks(() => panel.slots(), { ref: true }) }))

const panel = panelTest(() => renderToStaticMarkup(<HelpSheet />))

function search(query: string): string {
  const box = vi.mocked(jsxDEV).mock.calls.findLast(([tag]) => tag === 'input')
  if (!box) throw new Error('Missing the search box')
  const { onChange } = box[1] as { onChange: (event: { target: { value: string } }) => void }
  onChange({ target: { value: query } })
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  panel.draw()
})

const guidesShown = async () => {
  await vi.waitFor(() => expect(panel.draw()).toContain('>Guides<'))
}

it('lists every guide after the shortcuts, each opening in a new tab', async () => {
  await guidesShown()
  const html = panel.draw()
  for (const { title } of GUIDES) expect(html).toContain(title)
  expect(html.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(GUIDES.length + 2)
  expect(html.match(/opens in a new tab/g)).toHaveLength(GUIDES.length + 2)
  expect(html.indexOf('<kbd>')).toBeLessThan(html.indexOf('>Guides<'))
})

it('finds guides and shortcuts with one box, and says so when it finds neither', async () => {
  await guidesShown()
  const inventory = search('inventory')
  expect(inventory).toContain('Compare a resource inventory')
  expect(inventory).not.toMatch(/<kbd>|Nothing matches/)
  const zoom = search('zoom')
  expect(zoom).toContain('<kbd>')
  expect(zoom).not.toMatch(/>Guides<|Nothing matches/)
  expect(search('qqq')).toContain('Nothing matches')
})

it('does not say that nothing matches while the guides are on their way', async () => {
  expect(search('inventory')).not.toMatch(/Nothing matches|>Guides</)
  await guidesShown()
  expect(panel.draw()).toContain('Compare a resource inventory')
})

it('can find the project links by name', async () => {
  await guidesShown()
  const result = search('github')
  expect(result).toContain('Source on GitHub')
  expect(result).not.toContain('>Documentation ')
  expect(result).not.toContain('Nothing matches')
  expect(search('documentation')).toContain('github.com/sruja-ai/sruja#getting-started')
})
