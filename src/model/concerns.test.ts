import { expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { externalUrlsOf } from './externalLinks.ts'
import { sharedModel } from './sharedModel.ts'
import { parseModel } from './validate.ts'
import * as concerns from './concerns.ts'

const source = 'https://reports.example/private?week=7'
const cost = { category: 'Cost', status: 'Observed', impact: 'Storage spend doubled', owner: 'Data', assessed: '2026-10-01', source } as const
const drawing = { ...model([{ ...node('db', 'database'), concerns: [cost] }]), concerns: [cost] }

it('keeps diagram and block concerns through a private round trip', async () => {
  const read = await parseModel(JSON.parse(JSON.stringify(drawing)), [core])
  if (!read.ok) throw Error(read.errors.join())
  expect(read.model.concerns).toEqual([cost])
  expect(read.model.nodes[0]?.concerns).toEqual([cost])
})

it('previews private sources and removes them from every shared copy, keeping impact', () => {
  expect(externalUrlsOf(drawing)).toEqual([source, source])
  for (const audience of ['workspace', 'anyone'] as const) {
    for (const evidence of [true, false]) {
      const copy = sharedModel(drawing, evidence, audience)
      expect(JSON.stringify(copy)).not.toContain('reports.example')
      expect(copy.nodes[0]?.concerns?.[0]?.impact).toBe(cost.impact)
    }
  }
  expect(drawing.concerns[0]?.source).toBe(source)
})

it('rejects unsafe addresses and impossible assessment dates', async () => {
  const read = await parseModel({ ...drawing, concerns: [
    { ...cost, source: 'https://user:secret@tracker.test', assessed: '2026-02-30' },
  ] }, [core])
  if (!read.ok) throw Error(read.errors.join())
  expect(read.model.concerns).toEqual([{ category: 'Cost', status: 'Observed', impact: cost.impact, owner: 'Data' }])
  expect(read.warnings.length).toBeGreaterThan(0)
  expect(JSON.stringify(read.warnings)).not.toContain('secret')
})

it('flags absent, future and stale evidence independently of what the author believes', () => {
  const now = Date.parse('2026-12-30')
  expect(concerns.assessment(cost, now)).toContain('Stale')
  expect(concerns.assessment({ ...cost, assessed: '2026-10-02' }, now)).toBe('Assessed 2026-10-02')
  expect(concerns.assessment({ ...cost, assessed: '2027-01-01' }, now)).toContain('future')
  expect(concerns.assessment({ ...cost, assessed: undefined }, now)).toContain('No assessment')
  expect(concerns.assessment({ ...cost, source: undefined }, now)).toContain('No source')
})

// Near midnight UTC can be on another day. The browser check runs the form in zones ahead of and behind UTC.
it.each([new Date(2026, 11, 25, 0, 30), new Date(2026, 11, 25, 23, 30)])('reads the assessment date by the local calendar at %s', (now) => {
  expect(concerns.assessment({ ...cost, assessed: '2026-12-25' }, now.getTime())).toBe('Assessed 2026-12-25')
  expect(concerns.assessment({ ...cost, assessed: '2026-12-26' }, now.getTime())).toContain('future')
})

it('refuses unknown claim types instead of promoting them to observations', async () => {
  expect((await parseModel({ ...drawing, concerns: [{ ...cost, status: 'unknown' }] }, [core])).ok).toBe(false)
})

it.each([{ raw: [{ source }] }, { raw: 'extension' }, { raw: [null] }])('guards untyped flow metadata in previews and shares (%j)', async ({ raw }) => {
  const flow = { id: 'f', name: 'Test', steps: [], concerns: raw }
  const read = await parseModel({ ...model(), flows: [flow] }, [core])
  if (!read.ok) throw Error(read.errors.join())
  expect(() => externalUrlsOf(read.model)).not.toThrow()
  expect(JSON.stringify(sharedModel(read.model, true))).not.toContain('reports.example')
  expect(read.model.flows).toEqual([flow])
})
