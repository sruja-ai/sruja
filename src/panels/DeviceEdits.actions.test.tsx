import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AccountPlan } from '../io/accountPlans.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { writeDesign, type DesignEdit } from '../io/offlineDesigns.ts'
import { queuedProgress, writeProgress, type OfflineProgress } from '../io/offlineProgress.ts'
import { progressScope, queueEvent } from '../io/progressJournal.ts'
import { copyText } from '../io/systemClipboard.ts'
import { emptyModel } from '../model/defaults.ts'
import { node } from '../testing/fixtures.ts'
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { PendingDesign } from './DesignQueue.tsx'
import { OfflineEdits } from './OfflineEdits.tsx'
import { PlanDrawings } from './PlanDrawings.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  ...panelReactHooks(() => panel.slots()),
}))
vi.mock('../io/importExport.ts', () => ({ downloadDiagram: vi.fn() }))
vi.mock('../io/offlineDesigns.ts', () => ({ writeDesign: vi.fn() }))
vi.mock('../io/offlineProgress.ts', () => ({ queuedProgress: vi.fn(), writeProgress: vi.fn() }))
vi.mock('../io/systemClipboard.ts', () => ({ copyText: vi.fn() }))

const info = { id: 'plan', version: 'v1', at: 100, name: 'Migration' }
const base = { id: 'base', current: 'a', target: 'b', at: 100, items: [] }
const current = { name: 'Today', model: emptyModel() }
const target = { name: 'Tomorrow', model: {
  ...emptyModel(), nodes: [node('API', 'service')], layout: { API: { x: 0, y: 0, w: 160, h: 90 } },
} }
const edit: DesignEdit = {
  base: info, token: 'local', id: info.id,
  bundle: { current, target, history: [{ ...base, id: 'new', target: 'c' }, base] },
}
const row: OfflineProgress = {
  ...info, token: 'device',
  base: { ...base, items: [
    { key: 'a', item: 'API', status: 'Planned' }, { key: 'b', item: 'DB', status: 'Built' },
    { key: 'c', item: 'Cache', status: 'Planned' },
  ] },
  items: [
    { key: 'a', item: 'API', status: 'Built' }, { key: 'b', item: 'DB', status: '' },
    { key: 'c', item: 'Cache', status: 'Planned' },
  ],
}
const open = vi.fn()
const save = vi.fn()
const editing = vi.fn()
let plan: AccountPlan | undefined
let view: 'progress' | 'queue' | 'drawings'
let busy: boolean
const panel = panelTest(() => renderToStaticMarkup(
  view === 'progress' ? <OfflineEdits uid="owner" busy={busy} open={open} />
    : view === 'queue' ? <PendingDesign uid="owner" disabled={busy} edit={edit} plan={plan} removed={!plan} />
    : <PlanDrawings bundle={edit.bundle} edit={save} onEditing={editing} />,
))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { confirm: vi.fn() }))
  vi.mocked(queuedProgress).mockResolvedValue([row])
  panel.reset()
  busy = false
  plan = { info, bundle: { current, target: current, history: [base] } }
  view = 'drawings'
})
afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
})

function change(name: string, value: string) {
  const field = vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as {
    name?: string; onChange: (event: { target: { value: string } }) => void
  }).find(props => props?.name === name)
  if (!field) throw new Error('Missing ' + name)
  field.onChange({ target: { value } })
  return panel.draw()
}

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 0))
  return panel.draw()
}

it('locks the selected side until a valid connected draft is saved', async () => {
  panel.draw()
  expect(panel.click('Zoom in')).toContain('width:200%')
  expect(panel.click('Zoom out')).toContain('width:100%')
  panel.click('Zoom in')
  expect(panel.click('Target')).toContain('width:100%')
  panel.click('Edit diagram')
  expect(editing).toHaveBeenCalledWith(true)
  expect(panel.button('Current').disabled).toBe(true)
  expect(panel.button('Save diagram').disabled).toBe(true)
  expect(change('plan-block-name', '  ')).toContain('Enter a name for block API')
  expect(panel.button('Save diagram').disabled).toBe(true)
  change('plan-block-name', 'Gateway')
  change('plan-block-notes', 'Public entry')
  change('plan-block-type', 'database')
  panel.click('Add block')
  expect(panel.button('Add connection').disabled).toBe(true)
  change('plan-destination', 'API')
  expect(panel.click('Add connection')).toContain('2 blocks · 1 connections')
  change('plan-block', 'API')
  save.mockResolvedValueOnce(undefined)
  expect(panel.click('Save diagram')).toContain('Saving…')
  expect(await settle()).not.toContain('Cancel editing')
  expect(save).toHaveBeenCalledWith('target', expect.objectContaining({
    nodes: [expect.objectContaining({ name: 'Gateway', notes: 'Public entry' }), expect.objectContaining({ type: 'database', props: {} })],
    edges: [expect.objectContaining({ to: 'API' })],
  }))
  expect(editing).toHaveBeenLastCalledWith(false)
  expect(target.model.nodes).toEqual([node('API', 'service')])
})

it.each([new Error('No space'), null])('retains a downloadable draft after a failed save (%s)', async reason => {
  panel.draw()
  panel.click('Edit diagram')
  panel.click('Add block')
  change('plan-block-name', 'Draft')
  save.mockRejectedValueOnce(reason)
  panel.click('Save diagram')
  expect(await settle()).toContain(reason?.message ?? 'Could not save this diagram')
  panel.click('Download diagram')
  expect(downloadDiagram).toHaveBeenCalledWith(expect.objectContaining({
    nodes: [expect.objectContaining({ name: 'Draft' })],
  }), 'Today')
  expect(panel.click('Cancel editing')).toContain('0 blocks')
  expect(panel.button('Target').disabled).toBe(false)
})

it('protects unsynced drawings when the account plan is unavailable', () => {
  view = 'queue'
  plan = undefined
  const html = panel.draw()
  expect(html).toContain('Migration')
  expect(html).toContain('Account plan unavailable')
  expect(html).not.toContain('Retry diagram sync')
  panel.click('Download current')
  panel.click('Download target')
  expect(downloadDiagram).toHaveBeenNthCalledWith(1, current.model, current.name)
  expect(downloadDiagram).toHaveBeenNthCalledWith(2, target.model, target.name)
})

it('offers inspection instead of retrying divergent drawings', () => {
  view = 'queue'
  plan!.bundle.history = [{ ...base, target: 'different', id: 'other' }]
  const html = panel.draw()
  expect(html).toContain('View account version')
  expect(html).toContain('Sync paused')
  expect(html).not.toContain('Retry diagram sync')
  expect(html).not.toContain('Edit diagram')
})

it('halts retry when retaining both revisions would exceed the size limit', () => {
  view = 'queue'
  plan!.bundle.current = { ...current, model: { ...emptyModel(), nodes: [{ ...node('A', 'service'), notes: 'x'.repeat(700000) }] } }
  expect(panel.draw()).toContain('exceed 700 KB')
  expect(panel.draw()).not.toContain('Retry diagram sync')
})

it('retries pending sync and checks the token before discarding', async () => {
  view = 'queue'
  const retry = vi.fn()
  const reload = vi.fn()
  window.addEventListener('sruja-resume-progress', retry)
  window.addEventListener(queueEvent, reload)
  expect(panel.draw()).toContain('Sync pending')
  panel.click('Retry diagram sync')
  expect(retry).toHaveBeenCalledOnce()
  panel.click('Discard diagram edits')
  expect(writeDesign).not.toHaveBeenCalled()
  vi.mocked(window.confirm).mockReturnValue(true)
  vi.mocked(writeDesign).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  panel.click('Discard diagram edits')
  expect(await settle()).toContain('Could not discard')
  expect(writeDesign).toHaveBeenCalledWith(progressScope('owner'), info.id, edit.token, null)
  expect(reload).not.toHaveBeenCalled()
  panel.click('Discard diagram edits')
  await settle()
  expect(reload).toHaveBeenCalledOnce()
})

it('copies only changed statuses and keeps the plan accessible', async () => {
  view = 'progress'
  panel.draw()
  expect(await settle()).toContain('Pending edits on this device (1)')
  panel.click('Review plan')
  expect(open).toHaveBeenCalledWith(info.id)
  vi.mocked(copyText).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  panel.click('Copy edits')
  expect(await settle()).toContain('Could not copy edits')
  expect(copyText).toHaveBeenCalledWith('API · Built\nDB · Unspecified')
  panel.click('Copy edits')
  expect(await settle()).toContain('Edits copied')
})

it.each([true, false])('confirms progress discard and reports the storage result (%s)', async cleared => {
  view = 'progress'
  panel.draw()
  await settle()
  panel.click('Discard…')
  panel.click('Cancel')
  expect(writeProgress).not.toHaveBeenCalled()
  panel.click('Discard…')
  busy = true
  panel.draw()
  expect(panel.button('Discard device edits').disabled).toBe(true)
  busy = false
  panel.draw()
  if (cleared) vi.mocked(writeProgress).mockResolvedValueOnce(true)
  else vi.mocked(writeProgress).mockRejectedValueOnce(new Error())
  panel.click('Discard device edits')
  expect(await settle()).toContain(cleared ? 'account plan is unchanged' : 'could not be removed')
  expect(writeProgress).toHaveBeenCalledWith(progressScope('owner'), info.id, row.token, null)
  expect(queuedProgress).toHaveBeenCalledTimes(2)
})

it('ignores stale reads after focus refresh and warns about unreadable records', async () => {
  view = 'progress'
  let finish!: (rows: OfflineProgress[]) => void
  const pending = new Promise<OfflineProgress[]>(resolve => { finish = resolve })
  vi.mocked(queuedProgress).mockReturnValueOnce(pending).mockImplementationOnce(async (_, invalid) => {
    invalid?.()
    return [row]
  })
  panel.draw()
  window.dispatchEvent(new Event('focus'))
  expect(await settle()).toContain('left untouched')
  finish([])
  expect(await settle()).toContain('Review plan')
  vi.mocked(queuedProgress).mockRejectedValueOnce(new Error())
  window.dispatchEvent(new Event(queueEvent))
  expect(await settle()).toContain('Check browser storage')
})
