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
 * asked its questions, and has nothing sitting on top of anything else.
 */
const drawings = Object.entries(
  import.meta.glob<string>('../../examples/*.json', { eager: true, query: '?raw', import: 'default' }),
).toSorted(([one], [other]) => one.localeCompare(other))

const packs = [core, healthcare, dataLake, components]
const name = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace('.json', '')

describe('the systems that were drawn with the app', () => {
  it('are twenty', () => {
    expect(drawings).toHaveLength(20)
  })

  describe.each(drawings)('%s', (path, text) => {
    const open = () => parseModel(JSON.parse(text), packs)

    it('opens as the app would keep it, with nothing to say against it', async () => {
      const opened = await open()

      expect(opened.ok, name(path)).toBe(true)
      if (opened.ok) expect(opened.warnings, name(path)).toEqual([])
    })

    it('is asked questions by the review', async () => {
      const opened = await open()

      if (opened.ok) expect(runRules(opened.model, packs).length, name(path)).toBeGreaterThan(0)
    })

    it('has nothing sitting on top of anything else', async () => {
      const opened = await open()

      if (opened.ok) expect(overlapsOf(opened.model), name(path)).toEqual([])
    })
  })
})
