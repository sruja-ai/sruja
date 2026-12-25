import { describe, expect, it } from 'vitest'
import { core } from './core/manifest.ts'
import { packRegistry } from './appRegistry.ts'
import { createRegistry } from './registry.ts'
import type { Bundled } from './registry.ts'
import type { PackManifest } from './types.ts'

const privacy: PackManifest = {
  id: 'privacy',
  name: 'Privacy',
  version: '1.0.0',
  description: 'Asks about personal data.',
  rules: [{ id: 'asks', severity: 'high', appliesTo: ['node'], question: 'Why?', why: 'Because.' }],
}

const bundled = (manifest: unknown): Bundled => ({
  folder: typeof manifest === 'object' && manifest && typeof (manifest as { id?: unknown }).id === 'string' ? (manifest as { id: string }).id : 'unknown',
  load: () => Promise.resolve(manifest),
})
const missing = (): Bundled => ({ folder: 'elsewhere', load: () => Promise.reject(new Error('chunk failed to load')) })

describe('the pack registry', () => {
  it('lists the bundled packs once they are loaded, core first', async () => {
    const registry = createRegistry([bundled(privacy)])

    expect(await registry.list()).toEqual([{ id: 'core', pack: core, problems: [] }, { id: 'privacy', pack: privacy, problems: [] }])
    expect(registry.status('privacy')).toEqual({ state: 'ready', pack: privacy })
  })

  it('keeps a malformed pack out, and keeps its problems for the menu to show', async () => {
    const registry = createRegistry([bundled({ id: 'broken', name: 'Broken' })])
    await registry.whenLoaded()

    expect(registry.status('broken')).toEqual({ state: 'broken', problems: ['version: is missing', 'description: is missing'] })
    expect(await registry.list()).toEqual([{ id: 'core', pack: core, problems: [] }, { id: 'broken', problems: ['version: is missing', 'description: is missing'] }])
  })

  it('is not disturbed by a pack whose file cannot be loaded, or by a pack with no id', async () => {
    const registry = createRegistry([missing(), bundled({ name: 'No id' }), bundled(privacy)])
    await registry.whenLoaded()

    expect(registry.status('elsewhere')).toEqual({ state: 'broken', problems: ['its files could not be loaded'] })
    expect(registry.status('privacy')).toEqual({ state: 'ready', pack: privacy })
    expect((await registry.list()).map((pack) => pack.id)).toEqual(['core', 'elsewhere', 'unknown', 'privacy'])
  })

  it('keeps the first of two packs that claim the same id', async () => {
    const registry = createRegistry([bundled(privacy), bundled({ ...privacy, version: '2.0.0' })])
    await registry.whenLoaded()

    expect(registry.status('privacy')).toEqual({ state: 'ready', pack: privacy })
    expect((await registry.list()).filter((pack) => pack.id === 'privacy')).toHaveLength(2)
  })

  it('loads the packs only once, however often it is asked', async () => {
    let loads = 0
    const registry = createRegistry([{ folder: 'privacy', load: () => (loads++, Promise.resolve(privacy)) }])

    await Promise.all([registry.list(), registry.list(), registry.whenLoaded()])
    await registry.list()

    expect(loads).toBe(1)
  })
})

describe('trying again after a pack’s file did not arrive', () => {
  /** A pack whose file arrives only once `arrive` is called. */
  const late = () => {
    let isThere = false
    let loads = 0
    const folder: Bundled = { folder: 'privacy', load: () => (loads++, isThere ? Promise.resolve(privacy) : Promise.reject(new Error('offline'))) }
    return { folder, arrive: () => (isThere = true), loads: () => loads }
  }

  it('marks the pack, stays so while the file is away, and loads it once the file is there', async () => {
    const pack = late()
    const registry = createRegistry([pack.folder])
    await registry.whenLoaded()
    expect(registry.activeFor([{ id: 'privacy' }]).leftOut[0]?.canRetry).toBe(true)

    expect(await registry.retry()).toBe(false)
    expect(registry.activeFor([{ id: 'privacy' }]).leftOut[0]?.canRetry).toBe(true)

    pack.arrive()
    expect(await Promise.all([registry.retry(), registry.retry()])).toEqual([true, true])
    expect(registry.status('privacy')).toEqual({ state: 'ready', pack: privacy })
    expect(pack.loads()).toBe(3)
  })

  it('loads nothing again where every file arrived', async () => {
    let loads = 0
    const registry = createRegistry([{ folder: 'broken', load: () => (loads++, Promise.resolve({ id: 'broken' })) }])

    expect(await registry.retry()).toBe(true)
    expect(loads).toBe(1)
  })
})

describe('which packs a diagram runs with', () => {
  const ref = { id: 'privacy', version: '1.0.0' }

  it('is core and every listed pack that is installed', async () => {
    const registry = createRegistry([bundled(privacy)])
    await registry.whenLoaded()

    expect(registry.activeFor(undefined)).toEqual({ packs: [core], leftOut: [] })
    expect(registry.activeFor([])).toEqual({ packs: [core], leftOut: [] })
    expect(registry.activeFor([ref])).toEqual({ packs: [core, privacy], leftOut: [] })
  })

  it('takes core in a diagram\'s list as given, because it is always on', async () => {
    const registry = createRegistry([bundled(privacy)])
    await registry.whenLoaded()

    expect(registry.activeFor([{ id: 'core', version: '0.1.0' }, ref])).toEqual({ packs: [core, privacy], leftOut: [] })
  })

  it('leaves out a pack that is not installed, and says why', async () => {
    const registry = createRegistry([bundled(privacy)])
    await registry.whenLoaded()

    expect(registry.activeFor([{ id: 'nope', version: '1.0.0' }]).leftOut).toEqual([
      { id: 'nope', reason: 'is not installed in this copy of the app. Its blocks are shown as generic blocks and its questions are not asked.' },
    ])
  })

  it('leaves out a malformed pack, and says what is wrong with it', async () => {
    const registry = createRegistry([bundled({ id: 'broken', name: 'Broken' })])
    await registry.whenLoaded()

    expect(registry.activeFor([{ id: 'broken' }]).leftOut).toEqual([
      { id: 'broken', reason: 'could not be loaded: version: is missing. Its blocks are shown as generic blocks and its questions are not asked.' },
    ])
  })

  it('leaves out a pack that repeats a rule id of one already active', async () => {
    const copy: PackManifest = { ...privacy, id: 'privacy-again', name: 'Privacy again' }
    const registry = createRegistry([bundled(privacy), bundled(copy)])
    await registry.whenLoaded()

    expect(registry.activeFor([ref, { id: 'privacy-again' }])).toEqual({
      packs: [core, privacy],
      leftOut: [{ id: 'privacy-again', reason: 'was not switched on: its rule "asks" has the same id as one in "Privacy".' }],
    })
  })
})

describe('the packs that ship with the app', () => {
  it('are all well-formed', async () => {
    const listed = await packRegistry.list()

    expect(listed.map((pack) => pack.id)).toEqual(['core', 'aws', 'azure', 'component-design', 'gcp-data-lake', 'healthcare-india'])
    for (const pack of listed) expect(pack.problems, pack.id).toEqual([])
  })
})
