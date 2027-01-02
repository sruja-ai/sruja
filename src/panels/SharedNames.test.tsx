import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Model } from '../model/types.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { model, node } from '../testing/fixtures.ts'
import { EvidenceOption } from './EvidenceOption.tsx'
import type { ShareActions, ShareSheet } from './share.ts'
import { SharedNames } from './SharedNames.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const RESPONSIBLE = [{ aspect: 'security', responsible: 'Asha' }]
const drawing = (more: Partial<Model> = {}): Model => ({ ...model([node('svc1', 'service')]), ...more })

beforeEach(() => {
  const kept = new Map<string, string>()
  useDiagramStorage({ getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key) })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
})

it.each([
  ['nobody', drawing(), ''],
  ['who is responsible', drawing({ responsibilities: RESPONSIBLE }), 'The names of those responsible go with the link.'],
  ['the owner of the diagram', drawing({ about: { owner: 'Payments team' } }), 'The names of owners go with the link.'],
  ['the owner of a block', drawing({ nodes: [{ ...node('svc1', 'service'), about: { owner: 'Payments team' } }] }), 'The names of owners go with the link.'],
  ['both', drawing({ about: { owner: 'Payments team' }, responsibilities: RESPONSIBLE }), 'The names of owners and those responsible go with the link.'],
  ['only what cannot be read', drawing({ responsibilities: [{ aspect: 'security' }] as unknown as Model['responsibilities'] }), ''],
])('says before a link is sent whose names it carries: %s', async (_what, named, said) => {
  await useDiagrams.getState().importModel(drawing(), 'Orders')
  useDiagram.setState({ model: named })
  expect(renderToStaticMarkup(<SharedNames includeEvidence={false} />)).toBe(said && `<p class="dialog__text">${said}</p>`)
})

it('names those in the records of policy checks only when evidence goes too', async () => {
  await useDiagrams.getState().importModel(drawing(), 'Orders')
  useDiagram.setState({ model: drawing({ about: { owner: 'Payments team' }, responsibilities: RESPONSIBLE, policyRecords: ['one that does not read'] }) })
  const said = (includeEvidence: boolean) => renderToStaticMarkup(<SharedNames includeEvidence={includeEvidence} />)
  expect(said(false)).toContain('The names of owners and those responsible go with the link.')
  expect(said(true)).toContain('The names of owners, those responsible and people in the evidence and decisions about policy checks go with the link.')
  useDiagram.setState({ model: drawing({ policyRecords: [] }) })
  expect(said(true)).toBe('')
})

it('warns that decision prose and ADR links travel with the link', async () => {
  await useDiagrams.getState().importModel(drawing(), 'Orders')
  const decisions: Model['decisions'] = [
    { id: 'd1', target: 'svc1', statement: 'Keep a read replica.', status: 'accepted', link: 'https://example.com/adr/12' },
  ]
  useDiagram.setState({ model: drawing({ decisions }) })
  const said = renderToStaticMarkup(<SharedNames includeEvidence={false} />)
  expect(said).toContain('Decision prose and ADR links go with the link')
  expect(said).toContain('whoever opens it can read them')
  useDiagram.setState({ model: drawing() })
  expect(renderToStaticMarkup(<SharedNames includeEvidence={false} />)).toBe('')
})

it('says that evidence and decisions are left out only when there are some and evidence is not included', async () => {
  await useDiagrams.getState().importModel(drawing(), 'Orders')
  const said = (includeEvidence: boolean) => renderToStaticMarkup(<EvidenceOption sheet={{ includeEvidence, doing: 'nothing' } as ShareSheet} actions={{} as ShareActions} />)
  const LEFT_OUT = 'They are left out, so people who open the link will not see them.'
  useDiagram.setState({ model: drawing({ policyRecords: ['one that does not read'] }) })
  expect(said(false)).toContain(LEFT_OUT)
  expect(said(true)).not.toContain(LEFT_OUT)
  useDiagram.setState({ model: drawing({ nodes: [{ ...node('svc1', 'service'), evidence: { instances: { origin: 'inferred' } } }] }) })
  expect(said(false)).toContain('Include evidence')
  expect(said(false)).not.toContain(LEFT_OUT)
})
