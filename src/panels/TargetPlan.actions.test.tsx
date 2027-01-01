import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { panelReactHooks, panelTest, label } from '../testing/panelTest.ts'
import type { ContextType } from 'react'
import { model, node } from '../testing/fixtures.ts'
import { core } from '../packs/core/manifest.ts'
import type { ProgressSync } from '../io/progressSync.ts'
import { drawingDifferences } from '../io/drawingDifferences.ts'
import { targetChanges, itemLabel } from '../io/targetChanges.ts'
import { TargetPlan } from './TargetPlan.tsx'
import { PlanSync } from './planSync.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  ...panelReactHooks(() => panel.slots()),
}))
vi.mock('./useTargetHistory.ts', () => ({ useTargetHistory: () => history() }))
vi.mock('../io/systemClipboard.ts', () => ({ copyText: (text: string) => copy(text) }))
vi.mock('./PlanHistory.tsx', () => ({
  PlanHistory: ({ clear }: { clear: () => void }) => <button onClick={clear}>Clear history</button>,
}))

const current = { model: model([{ ...node('old', 'service'), name: 'Legacy' }], []), packs: [core] }
const target = { model: model([{ ...node('new', 'queue'), name: 'Events' }], []), packs: [core] }
const pair = { currentId: 'local', targetId: 'future' }
const items = targetChanges(drawingDifferences(current, target, true)).map(row => ({
  key: row.key, item: itemLabel(row), status: row.change === 'add' ? 'Planned' : '',
}))
const latest = { current: 'a', target: 'b', id: 'change', at: 1, items }
const info = { id: 'account', version: 'v2', name: 'Order plan', at: 1 }
const bundle = {
  current: { name: 'Now', model: current.model }, target: { name: 'Next', model: target.model }, history: [latest],
}
const plan = { info, bundle }
const history = vi.fn()
const persist = vi.fn()
const copy = vi.fn()
const show = vi.fn()
const account = { identity: 'owner', busy: false, upload: vi.fn(), remove: vi.fn(), browse: vi.fn() }
const engine = { read: () => live, resolve: vi.fn(), edit: vi.fn(), save: vi.fn(), refresh: vi.fn() }
let live: ReturnType<ProgressSync['read']>
let sync: ContextType<typeof PlanSync>
const panel = panelTest(() => renderToStaticMarkup(
  <PlanSync.Provider value={sync}>
    <TargetPlan current={current} target={target} currentName="Now" targetName="Next" reverse={!!sync?.bundle}
      pair={sync?.bundle ? undefined : pair} onShow={show} />
  </PlanSync.Provider>,
))
function select(name: string) {
  return vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'select' && (props as { name: string }).name === name)![1] as {
    disabled?: boolean; onChange(event: { target: { value: string } }): void
  }
}
function cloud() {
  sync = { ...account, bundle, engine: engine as unknown as ProgressSync }
}
const saved = { ready: true, latest, history: [latest], persist }
beforeEach(() => {
  vi.resetAllMocks()
  panel.reset()
  sync = null
  live = { plan }
  history.mockReturnValue(saved)
  persist.mockResolvedValue(true)
  copy.mockResolvedValue(true)
})
afterEach(() => panel.dispose())

it('requires saving a local edit before highlighting and keeps cleared work unsaved', async () => {
  expect(panel.draw()).toContain('Saved locally')
  panel.click('Highlight on current diagram')
  expect(show).toHaveBeenCalledWith([{ key: items[0]!.key, item: 'Add Events', status: 'Planned' }])
  select('change-status').onChange({ target: { value: 'Built' } })
  expect(panel.draw()).toContain('1 of 2 built')
  expect(panel.button('Highlight on current diagram').disabled).toBe(true)
  panel.click('Save progress')
  await Promise.resolve()
  expect(persist).toHaveBeenCalledWith([{ ...items[0], status: 'Built' }, items[1]])
  panel.click('Clear history')
  await Promise.resolve()
  expect(persist).toHaveBeenLastCalledWith(null)
  expect(panel.draw()).toContain('The open changes are unsaved')
})

it('does not carry stale statuses to a changed drawing and exports the deployment caveat', async () => {
  history.mockReturnValue({ ...saved, stale: true })
  expect(panel.draw()).toContain('No implementation statuses reported')
  panel.click('Copy plan')
  await Promise.resolve()
  expect(panel.draw()).toContain('Plan copied')
  expect(copy).toHaveBeenCalledWith(expect.stringContaining('Verify deployment separately'))
  expect(copy.mock.calls[0]![0]).not.toContain('Planned')
})

it('distinguishes creating an account plan from replacing a chosen destination', () => {
  sync = account
  panel.draw()
  panel.click('Find existing plan')
  expect(account.browse).toHaveBeenCalledOnce()
  sync = { ...account, plans: [info] }
  panel.draw()
  panel.click('Create account plan')
  expect(account.upload).toHaveBeenCalledWith(bundle, undefined)
  select('account-destination').onChange({ target: { value: info.id } })
  expect(panel.draw()).toContain('keep earlier progress')
  panel.click('Update account plan')
  expect(account.upload).toHaveBeenLastCalledWith(bundle, info)
})

it('treats offline drafts as editable but blocks further edits on an online failure', () => {
  cloud()
  live = { plan, draft: items, error: 'Retry needed', offline: true }
  panel.draw()
  expect(select('change-status').disabled).toBeFalsy()
  select('change-status').onChange({ target: { value: 'Built' } })
  expect(engine.edit).toHaveBeenCalledWith(items[0]!.key, 'Built')
  live.offline = false
  panel.draw()
  expect(select('change-status').disabled).toBe(true)
  panel.click('Retry sync')
  expect(engine.save).toHaveBeenCalledOnce()
  live = { plan, error: 'Refresh needed' }
  panel.draw()
  panel.click('Retry sync')
  expect(engine.refresh).toHaveBeenCalledOnce()
})

it('explains where a restore landed and keeps account removal separate from local clearing', () => {
  cloud()
  sync = { ...sync!, restored: 'device' }
  live = { plan: { ...plan, fromDevice: true } }
  expect(panel.draw()).toContain('Account sync pending')
  live = { plan }
  sync.restored = 'account'
  expect(panel.draw()).toContain('Restored to your account')
  panel.click('Clear history')
  expect(account.remove).toHaveBeenCalledOnce()
  expect(persist).not.toHaveBeenCalled()
})

it('exports earlier edits before discarding them when the comparison changed', async () => {
  cloud()
  live = { plan, earlier: items, pending: { remote: plan, merge: null }, storageError: true }
  expect(panel.draw()).toContain('Could not update offline storage')
  panel.click('Copy earlier edits')
  await Promise.resolve()
  expect(copy).toHaveBeenCalledWith(items.map(row => row.item + ' · ' + (row.status || 'Unspecified')).join('\n'))
  expect(engine.resolve).not.toHaveBeenCalled()
  panel.click('Discard edits and review latest')
  expect(engine.resolve).toHaveBeenCalledWith(new Map())
})

it('requires a decision for every conflict and preserves an explicit unspecified choice', () => {
  cloud()
  const conflicts = items.map((row, index) => ({
    ...row, base: index ? 'Planned' : '', local: 'Built', remote: row.status,
  }))
  live.pending = { remote: plan, merge: { kind: 'progress', conflicts, items } }
  expect(panel.draw()).toContain('Another device changed these statuses')
  expect(select('change-status').disabled).toBe(true)
  panel.click('Keep mine')
  expect(panel.button('Apply choices').disabled).toBe(true)
  const buttons = vi.mocked(jsxDEV).mock.calls.filter(([tag]) => tag === 'button')
    .map(([, props]) => props as ReturnType<typeof panel.button>)
    .filter(props => label(props.children) === 'Use account')
  buttons[1]!.onClick()
  panel.draw()
  panel.click('Apply choices')
  expect(engine.resolve).toHaveBeenCalledWith(new Map([[items[0]!.key, 'Built'], [items[1]!.key, '']]))
})
