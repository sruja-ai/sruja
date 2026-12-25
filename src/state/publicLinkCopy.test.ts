import { beforeEach, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from './diagrams.ts'
import { publicLinkCopyOf } from './publicLinkCopy.ts'
import { useDiagram } from './store.ts'

const orders = (evidence: boolean, instances = 2): Model =>
  model([{ ...node('api', 'service', { instances }), ...(evidence ? { evidence: { instances: { origin: 'human' as const, actor: 'Asha' } } } : {}) }])

beforeEach(async () => {
  const kept = new Map<string, string>()
  useDiagramStorage({ getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key) })
  useDiagrams.setState(createDiagramsState(), true)
  await useDiagrams.getState().importModel(orders(true), 'Orders')
})

it('knows a link made with evidence from one made without, and both as up to date', () => {
  const { toShare } = useDiagrams.getState()

  expect(publicLinkCopyOf(toShare())).toBe('without-evidence')
  expect(publicLinkCopyOf(toShare(true))).toBe('with-evidence')
})

it('says a link is out of date after a change, whichever copy it holds', () => {
  const links = [useDiagrams.getState().toShare(), useDiagrams.getState().toShare(true)]
  useDiagram.setState({ model: orders(true, 3) })

  expect(links.map(publicLinkCopyOf)).toEqual(['out-of-date', 'out-of-date'])
})

it('says a link that carries evidence is out of date once the evidence is gone, and one without it is not', () => {
  const [without, withEvidence] = [useDiagrams.getState().toShare(), useDiagrams.getState().toShare(true)]
  useDiagram.setState({ model: orders(false) })

  expect(publicLinkCopyOf(without)).toBe('without-evidence')
  expect(publicLinkCopyOf(withEvidence)).toBe('out-of-date')
})
