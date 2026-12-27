import { expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { model, node } from '../testing/fixtures.ts'
import { maintenanceQueueOf } from './maintenanceQueue.ts'
import { portfolioFacts, portfolioScan } from './portfolio.ts'
import { structuralSnapshot } from './reviewDelta.ts'

it('keeps a future review visible even with a clean deployment and unchanged baseline', () => {
  const base = { ...model([node('api', 'service')]), about: { owner: 'Infra' } }
  const checked = { by: 'QA', at: '2027-01-01' }
  const drawing = { ...base, checked, reviewBaseline: { ...checked, snapshot: structuralSnapshot(base) },
    deployed: { scope: 'prod', mappings: {}, ignored: [], last: { at: '2026-12-20', partial: false, unresolved: 0 } } }
  const scan = portfolioScan(Date.parse('2026-12-26'), true)
  scan.add({ id: 'shop', name: 'Shop' }, drawing, [{ id: 'api', name: 'API', model: drawing }], packsOfModel)
  const rows = portfolioFacts(scan.finish(), 1, 100)
  expect(rows[0]?.flags['Review due or changed']).toBe(true)
  expect(maintenanceQueueOf(rows).drawings).toMatchObject([
    { diagramId: 'api', reasons: [{ words: 'Check review date', lens: 'about' }] },
  ])
})
