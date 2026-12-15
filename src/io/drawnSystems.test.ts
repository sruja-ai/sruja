import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as dataLake } from '../packs/gcpDataLake/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { manifest as components } from '../packs/componentDesign/manifest.ts'
import { overlapsOf } from '../model/overlaps.ts'
import { runRules } from '../rules/engine.ts'
import { parseModel } from '../model/validate.ts'

/*
 * Twenty systems were drawn with the app, to find what it could not say; docs/evaluation/SUMMARY.md says what that
 * showed. Each is kept in `examples/` as the file the app writes, so that every one goes on opening, goes on being
 * asked its questions, and has nothing sitting on top of anything else. Beside them ships the payments platform the
 * outside testers walk (docs/evaluation/outside-testing.md), which is not one of the twenty: it is a file of several
 * diagrams, and every diagram in it is held to the same bar.
 */
const files = Object.entries(
  import.meta.glob<string>('../../examples/*.json', { eager: true, query: '?raw', import: 'default' }),
).toSorted(([one], [other]) => one.localeCompare(other))

const packs = [core, healthcare, dataLake, components]
const name = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace('.json', '')

/** A file of one diagram holds the diagram itself; a file of several holds each of them, under its own name below. */
const systems = files.flatMap(([path, text]) => {
  const parsed: unknown = JSON.parse(text)
  const bundle = (parsed as { diagrams?: { model?: unknown }[] }).diagrams
  const models = (Array.isArray(bundle) ? bundle.map((entry) => entry?.model) : [parsed]).filter((model) => model !== undefined)
  return models.map((model, at) => ({
    model,
    label: models.length === 1 ? name(path) : `${name(path)}, diagram ${at + 1} of ${models.length}`,
  }))
})

describe('the systems that were drawn with the app', () => {
  it('are the twenty of the evaluation, with the payments platform the testers walk beside them', () => {
    expect(files).toHaveLength(21)
    expect(files.map(([path]) => name(path))).toContain('payments-platform')
  })

  it('holds twenty-four diagrams in all: the twenty, and the four levels of the payments platform', () => {
    expect(systems).toHaveLength(24)
  })

  describe.each(systems)('$label', ({ label, model }) => {
    const open = () => parseModel(model, packs)

    it('opens as the app would keep it, with nothing to say against it', async () => {
      const opened = await open()

      expect(opened.ok, label).toBe(true)
      if (opened.ok) expect(opened.warnings, label).toEqual([])
    })

    it('is asked questions by the review', async () => {
      const opened = await open()

      if (opened.ok) expect(runRules(opened.model, packs).length, label).toBeGreaterThan(0)
    })

    it('has nothing sitting on top of anything else', async () => {
      const opened = await open()

      if (opened.ok) expect(overlapsOf(opened.model), label).toEqual([])
    })
  })
})
