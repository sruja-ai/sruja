import { beforeEach, expect, it } from 'vitest'
import { parseSaved, serializeSaved } from '../io/storage.ts'
import { core } from '../packs/core/manifest.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { edge, model, node, savedWith, stored } from '../testing/fixtures.ts'
import { blankScene, focusPatch } from './brief.ts'
import { focusLabel, linkWarning, outlineOf } from './briefOutline.ts'
import { repointBlocks, repointEdges } from './flowTargets.ts'
import { readFlows } from './flowsRead.ts'
import { stepHoldMs } from './playback.ts'
import { briefTimeline } from './scenarioTimeline.ts'
import type { Flow, Model } from './types.ts'
import { parseModel } from './validate.ts'

const source: Flow = { id: 'share', name: 'Share', steps: [{ id: 'upload', actor: 'Patient', caption: 'Encrypt <here> & upload', type: 'message', edge: 'send' }] }
const before: Model = { ...model([node('browser', 'service'), node('server', 'service')], [edge('browser', 'server', {}, 'send')]), flows: [source] }
const store = useDiagram.getState
const current = () => store().model.flows!.at(-1)!
beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  store().openReady(before)
})

it('copies local scenes once, keeps the original, and undoes and redoes the entire creation', () => {
  const warnings: string[] = []
  expect(readFlows([source], before, warnings)).toEqual([source])
  expect(warnings).toEqual([])
  store().addBrief(source.id, true)
  const brief = current()
  expect(brief.steps).toHaveLength(7)
  expect(brief.steps[2]!.scene?.heading).toBe('Patient')
  expect(brief.steps[2]).toMatchObject({ caption: source.steps[0]!.caption, edge: 'send', type: 'message' })
  expect(store().model.flows![0]).toEqual(source)
  store().undo()
  expect(store().model.flows).toEqual([source])
  store().redo()
  expect(current()).toEqual(brief)
})

it('follows implementation ids across reorder, JSON, local save, copy and deletion without reusing missing ids', async () => {
  const id = store().addBrief(undefined, true)
  const requirement = current().steps[1]!
  const implementation = current().steps[3]!
  store().updateStep(id, requirement.id, { scene: { ...requirement.scene!, implementations: [implementation.id] } })
  store().moveStep(id, implementation.id, -1)
  const drawing = store().model
  const parsed = await parseModel(JSON.parse(JSON.stringify(drawing)), [core])
  expect(parsed).toMatchObject({ ok: true, warnings: [], model: { flows: drawing.flows } })
  const saved = savedWith([stored('home', 'Home', [], { model: drawing })])
  expect(parseSaved(serializeSaved(saved)).saved?.diagrams[0]?.model.flows).toEqual(drawing.flows)
  expect(outlineOf(drawing, current())).toContain('Implementation · 3')
  store().duplicateFlow(id)
  const copy = current()
  expect(copy.steps[1]!.scene!.implementations).toEqual([copy.steps[2]!.id])
  expect(copy.steps[2]!.id).not.toEqual(implementation.id)
  store().removeStep(copy.id, copy.steps[2]!.id)
  expect(store().addStep(copy.id, blankScene('Implementation'))).not.toBe(copy.steps[2]!.id)
  const scene = current().steps[1]!.scene!
  expect(linkWarning(current(), scene)).toContain('Missing')
  expect(linkWarning(current(), { ...scene, open: true })).toBe('')
})

it('keeps the caption and lost focus through delete, repair, undo and import, including a merge', () => {
  const id = store().addBrief(source.id, false)
  const step = current().steps[0]!
  store().updateBlock('browser', { name: 'New name' })
  expect(focusLabel(store().model, step)).toContain('New name')
  expect(repointEdges(store().model, new Map([['send', 'other']])).flows![1]!.steps[0]!.scene?.missingFocus).toBe(true)
  store().removeElements(['server'], [])
  const missing = current().steps[0]!
  expect(missing.scene?.missingFocus).toBe(true)
  expect(missing.edge).toBeUndefined()
  expect(missing.caption).toBe(step.caption)
  store().updateStep(id, step.id, focusPatch(missing, ['browser']))
  expect(current().steps[0]!.scene?.missingFocus).toBeUndefined()
  expect(repointBlocks(store().model, new Map([['browser', 'group']])).flows![1]!.steps[0]!.scene?.missingFocus).toBe(true)
  store().undo()
  expect(current().steps[0]).toEqual(missing)
  store().undo()
  expect(current().steps[0]).toEqual(step)
  const warnings: string[] = []
  const invalid = { ...step, edge: 'gone', scene: { ...step.scene, implementations: 'bad', durationMs: -2 } }
  const imported = readFlows([{ ...current(), steps: [invalid] }], before, warnings)![0]!.steps[0]!
  expect(imported).toEqual(missing)
  expect(warnings.length).toBeGreaterThanOrEqual(3)
})

it('includes camera time in the same hold as export and measures past the export limit', () => {
  const id = store().addBrief(undefined, false)
  const first = current().steps[0]!
  store().updateStep(id, first.id, { scene: { ...first.scene!, durationMs: 56100 } })
  store().addStep(id, blankScene('Decision'))
  const timeline = briefTimeline(store().model, current())
  expect(timeline.totalMs).toBe(60100)
  expect(timeline.steps.map(({ frame }) => stepHoldMs(frame))).toEqual([56100, 4000])
})
