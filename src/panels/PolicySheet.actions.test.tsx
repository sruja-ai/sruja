import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { useUi } from '../state/ui.ts'
import { PolicySheet } from './PolicySheet.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...panelReactHooks(() => panel.slots()),
  useLayoutEffect: panelReactHooks(() => panel.slots()).useEffect,
}))

const panel = panelTest(() => renderToStaticMarkup(<PolicySheet />))
const policy = {
  schemaVersion: 1, id: 'team-policy', name: 'Team policy', version: '1.0.0', maintainer: 'Team', description: 'Team checks',
  rules: [{ id: 'retry', severity: 'warn', appliesTo: ['queue'], question: 'Retry?', why: 'Recovery' }],
}

function change(id: string, target: { value?: string; files?: File[]; checked?: boolean }) {
  const input = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) =>
    tag === 'input' && (props as { id: string }).id?.includes(id))
  if (!input) throw new Error(`Missing input ${id}`)
  const props = input[1] as { onChange: (event: { target: typeof target }) => void }
  props.onChange({ target })
  return panel.draw()
}

beforeEach(() => {
  panel.reset()
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, getElementById: () => null }))
  useUi.setState({ checking: true, checkedPolicies: [], importedPolicies: [], policyAside: {} })
  panel.draw()
})

afterEach(() => {
  panel.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('keeps a file decision through URL retries and moves only superseded outcomes into history', async () => {
  const heading = { focus: vi.fn(), scrollIntoView: vi.fn() }
  const find = vi.fn<() => typeof heading | null>(() => heading)
  Object.assign(document, { getElementById: find })
  const file = new File([JSON.stringify(policy)], 'team.json')
  change('policy-file', { files: [file] })
  await vi.waitFor(() => expect(panel.draw()).toContain('File: team.json — 1 check read.'))
  panel.click('View policy results')
  expect(heading.focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(heading.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
  find.mockReturnValueOnce(null)
  change('team-policy', { value: 'Deferred until migration' })
  expect(panel.click(/^Set aside/)).toContain('Deferred until migration')

  expect(find).toHaveBeenLastCalledWith(expect.stringMatching(/team-policy%22$/))
  heading.focus.mockClear()
  const request = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...policy, id: 'remote-policy', name: 'Remote policy' }))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
  vi.stubGlobal('fetch', request)
  change('policy-url', { value: ' https://example.test/team.json ' })
  for (const outcome of ['Could not import policy.', 'Import complete.', 'Could not import policy.']) {
    panel.click('Fetch')
    await vi.waitFor(() => expect(panel.draw()).toContain(outcome))
    const [current = ''] = panel.draw().split('<details')
    expect(current).toContain('File: team.json')
    expect(current.includes('HTTP 503')).toBe(outcome !== 'Import complete.')
    expect(panel.draw()).toContain('Deferred until migration')
  }
  expect(heading.focus).not.toHaveBeenCalled()
  expect(panel.draw()).toContain('Earlier attempts (2)')
  expect(useUi.getState().checkedPolicies).toEqual(['team-policy', 'remote-policy'])
  expect(panel.click(/^Restore/)).toContain('Question restored.')
})

it('guards a pending fetch while the button remains focusable', async () => {
  const request = vi.fn().mockResolvedValue(new Response('', { status: 503 }))
  vi.stubGlobal('fetch', request)
  change('policy-choose-', { checked: true })
  const selected = useUi.getState().checkedPolicies
  expect(selected).toHaveLength(1)
  change('policy-url', { value: 'https://example.test/team.json' })
  expect(panel.click('Fetch')).toContain('aria-disabled="true"')
  panel.click('Reading…')
  expect(request).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(panel.draw()).toContain('HTTP 503'))
  expect(useUi.getState().checkedPolicies).toEqual(selected)
  expect(change('policy-file', { files: [] })).toContain('HTTP 503')
  change('policy-file', { files: [new File(['{'], 'bad.json')] })
  await vi.waitFor(() => expect(panel.draw()).toContain('malformed JSON'))
  expect(panel.draw()).toContain('HTTP 503')
})
