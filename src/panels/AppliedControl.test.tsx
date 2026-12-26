import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { ACCESS, ledgerModel, decision } from '../testing/policyRecords.ts'
import { AppliedControl } from './AppliedControl.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('./QuestionRecords.tsx', () => ({
  SheetRecords: ({ findings }: { findings: { targetId: string }[] }) => <p>{findings.map(f => f.targetId).join(',')}</p>,
}))

const visit = { diagram: 'shop', check: 'access/readers', version: ACCESS.version }
const render = () => renderToStaticMarkup(<AppliedControl edit={vi.fn()} bundled={null} />)

beforeEach(() => {
  const model = ledgerModel()
  model.policies = [{ ...ACCESS, rules: [{ ...ACCESS.rules[0]!, appliesTo: ['never'], control: { owner: 'Applied owner' } }] }]
  model.policyRecords = [decision(), decision({ policy: 'recovery', target: 'archive', id: 'other' })]
  useDiagrams.setState({ id: 'shop' })
  useDiagram.setState({ model })
  useUi.getState().setChecking(true, visit)
})

it('opens the applied check even when a session copy has the same id and no current finding exists', () => {
  useUi.setState({ importedPolicies: [{ policy: { ...ACCESS, name: 'Unapplied copy' }, content: '', source: 'session' }] })
  const html = render()
  expect(html).toContain('Applied owner')
  expect(html).toContain('No matching blocks or connections')
  expect(html).toContain('<p>ledger</p>')
  expect(html).not.toMatch(/archive|Unapplied copy/)
})

it('requires the same diagram, policy version and check', () => {
  for (const change of [{ diagram: 'elsewhere' }, { version: '1.0.1' }, { check: 'access/other' }]) {
    useUi.getState().setChecking(true, { ...visit, ...change })
    expect(render()).toContain('Scan again')
    expect(render()).not.toContain('Applied owner')
  }
})

it('forgets a control visit when closing or opening the regular policy sheet', () => {
  useUi.getState().setChecking(false)
  expect(useUi.getState().controlVisit).toBeNull()
  useUi.getState().setChecking(true, visit)
  useUi.getState().setChecking(true)
  expect(render()).toBe('')
})
