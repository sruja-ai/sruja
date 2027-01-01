import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { edge, node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { PlanHistory } from './PlanHistory.tsx'
import { PlanSync } from './planSync.ts'
import { description } from './revisionChoice.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  ...panelReactHooks(() => panel.slots(), { ref: true }),
}))
vi.mock('../io/importExport.ts', () => ({ downloadDiagram: vi.fn() }))

function example(): PlanBundle {
  const old = {
    ...emptyModel(),
    nodes: [node('API', 'service', { instances: 2, zones: 2 }), node('DB', 'database')],
    edges: [edge('API', 'DB', {}, 'read')],
    layout: { API: { x: 0, y: 0, w: 160, h: 90 }, DB: { x: 300, y: 0, w: 160, h: 90 } },
  }
  const current = { ...emptyModel(), nodes: [node('API', 'service', { instances: 1, zones: 1 })], layout: { API: old.layout.API } }
  const entry = (id: string, current: string, status: string) => ({
    id, at: 100, current, target: 'old-target', items: [{ key: 'read', item: 'Call DB', status }],
  })
  return {
    current: { name: 'Current', model: current }, target: { name: 'Next', model: old },
    history: [entry('new', 'new-current', 'Built'), entry('prior', 'new-current', ''), entry('saved', 'old-current', 'Planned')],
    revisions: [{ id: 'saved', current: { name: 'Earlier', model: old }, target: { name: 'Next', model: current } }],
  }
}

let bundle: PlanBundle
let account: boolean
let editable: boolean
let busy: boolean
const restore = vi.fn()
const clear = vi.fn()
const panel = panelTest(() => renderToStaticMarkup(
  <PlanSync.Provider value={account ? { identity: 'owner', busy, bundle, browse: vi.fn(), remove: vi.fn(), upload: vi.fn(),
    restoreRevision: editable ? restore : undefined } : null}>
    <PlanHistory history={bundle.history} clear={clear} busy={busy} account={account} />
  </PlanSync.Provider>,
))

beforeEach(() => {
  vi.clearAllMocks()
  panel.reset()
  bundle = example()
  account = editable = true
  busy = false
})
afterEach(() => panel.dispose())

function preview() {
  panel.draw()
  return panel.click('Preview revision')
}

function change(name: string, target: { selectedIndex?: number; checked?: boolean }) {
  const field = vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as {
    name?: string; onChange: (event: { target: typeof target }) => void
  }).find(props => props?.name === name)
  if (!field) throw new Error('Missing ' + name)
  field.onChange({ target })
  return panel.draw()
}

it.each([true, false])('requires a separate confirmation to remove history, account=%s', cloud => {
  account = cloud
  const start = cloud ? 'Delete from account' : 'Forget plan'
  const finish = cloud ? 'Remove account plan' : 'Remove saved plan'
  const history = panel.draw()
  expect(history).toContain('New diagram revision')
  expect(history).toContain('Unspecified → Built')
  expect(history.includes('Preview revision')).toBe(cloud)
  expect(panel.click(start)).toContain(cloud ? 'your account' : 'this browser')
  panel.click('Cancel')
  expect(clear).not.toHaveBeenCalled()
  panel.click(start)
  busy = true
  panel.draw()
  expect(panel.button(finish).disabled).toBe(true)
  busy = false
  panel.draw()
  panel.click(finish)
  expect(clear).toHaveBeenCalledOnce()
})

it('allows read-only inspection, zoom and download without restoring', () => {
  editable = false
  expect(preview()).toContain('Resolve pending changes')
  expect(panel.button('Restore as new revision').disabled).toBe(true)
  expect(panel.button('Zoom out').disabled).toBe(true)
  expect(panel.click('Zoom in')).toContain('width:200%')
  panel.click('Zoom in')
  panel.click('Zoom in')
  expect(panel.button('Zoom in').disabled).toBe(true)
  panel.click('Zoom out')
  expect(panel.click(/DB · block added/)).toContain('Item absent')
  expect(panel.click('Show all')).not.toContain('Item absent')
  panel.click(/^Target/)
  panel.click('Download diagram')
  expect(downloadDiagram).toHaveBeenCalledWith(bundle.revisions![0]!.target.model, 'Next')
  expect(panel.click('Cancel preview')).not.toContain('Revision comparison')
  expect(restore).not.toHaveBeenCalled()
})

it('requires review of missing endpoints and commits both sides in one restore', async () => {
  const before = structuredClone(bundle)
  expect(preview()).toContain('Drawing name changed')
  panel.click(/connection added/)
  panel.click(/^Target/)
  expect(panel.click(/DB · block removed/)).toContain('2 selected · 1 Current · 1 Target')
  const review = panel.click('Review selection')
  expect(review).toContain('Your selection (2)')
  expect(review).toContain('Required changes (2)')
  expect(review).toContain('Add “DB” on Current')
  expect(review).toContain('Remove “DB” on Target')
  expect(review).toContain('After selection')
  expect(review).not.toContain('Download diagram')
  expect(restore).not.toHaveBeenCalled()
  expect(panel.click('Back to changes')).toContain('2 selected')
  panel.click('Review selection')
  restore.mockResolvedValueOnce(undefined)
  panel.click('Confirm restore')
  await Promise.resolve()
  expect(restore).toHaveBeenCalledExactlyOnceWith('saved', [
    expect.objectContaining({ side: 'current', id: 'read' }), expect.objectContaining({ side: 'target', id: 'DB' }),
  ])
  expect(panel.draw()).not.toContain('Cancel preview')
  expect(bundle).toEqual(before)
})

it('narrows settings, reverts choices and rejects stale confirmation', () => {
  preview()
  panel.click(/API · block changed/)
  expect(change('restore-scope', { selectedIndex: 1 })).toContain('Also include')
  expect(change('additional-setting', { checked: true })).toContain('2 selected')
  expect(change('additional-setting', { checked: false })).toContain('1 selected')
  change('restore-scope', { selectedIndex: 0 })
  expect(panel.click(/API · block changed/)).not.toContain('Clear selection')
  panel.click(/API · block changed/)
  expect(panel.click('Clear selection')).not.toContain('Review selection')
  panel.click(/API · block changed/)
  change('restore-scope', { selectedIndex: 1 })
  expect(panel.click('Review selection')).toMatch(/Restore (instances|zones) for “API” on Current/)
  bundle = structuredClone(bundle)
  panel.draw()
  expect(panel.click('Confirm restore')).toContain('The plan changed')
  expect(restore).not.toHaveBeenCalled()
})

it('keeps the preview open on a failed full restore and supports retry', async () => {
  preview()
  expect(panel.click('Restore as new revision')).toContain('Restore both drawings')
  restore.mockRejectedValueOnce(new Error('Account unavailable'))
  panel.click('Confirm restore')
  await Promise.resolve()
  expect(panel.draw()).toContain('Account unavailable')
  restore.mockResolvedValueOnce(undefined)
  panel.click('Confirm restore')
  expect(restore).toHaveBeenLastCalledWith('saved', undefined)
})

it('reports references blocking a selective removal before enabling confirmation', () => {
  bundle.target.model.dismissed = ['core-no-timeout:read']
  preview()
  panel.click(/^Target/)
  panel.click(/DB · block removed/)
  expect(panel.click('Review selection')).toContain('review record')
  expect(restore).not.toHaveBeenCalled()
})

it('starts on the changed target and handles identical drawings', () => {
  bundle.current = bundle.revisions![0]!.current
  expect(preview()).toContain('block removed')
  expect(panel.click(/^Current/)).toContain('No drawing changes')
  expect(description({ id: 'e', kind: 'connection', side: 'target', change: 'changed', label: 'A → B', setting: 'call' }))
    .toBe('Restore interaction and call for A → B on Target')
})
