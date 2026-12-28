import type { DependencyList, EffectCallback } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import { core } from '../packs/core/manifest.ts'
import type { Model } from '../model/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { ComparisonResult } from './ComparisonResult.tsx'

const policy: Policy = {
  schemaVersion: 1, id: 'risk', name: 'Recovery', version: '1', maintainer: 'Risk', description: '',
  rules: [{ id: 'owner', appliesTo: ['database'], severity: 'warn', question: 'Who owns recovery?',
    why: 'Route incidents.', when: { prop: 'owner', isEmpty: true } }],
}
const mine = { ...model([node('db', 'database')]), policies: [policy] }

it.each([
  ['removed policy', { ...mine, policies: [] }],
  ['dismissed question', { ...mine, dismissed: ['risk/owner:db'] }],
])('shows a hidden question separately for a %s', (_, other) => {
  const html = renderToStaticMarkup(<ComparisonResult mine={mine} other={other} packs={packsOfModel(mine)} otherName="Candidate" />)
  expect(html).toMatch(/Hidden by review changes[^]*?Who owns recovery\?[^]*?Settled by Candidate/)
  expect(html).toContain('Nothing is settled.')
  expect(html).not.toContain('every question this design is asked')
})

// Whether the packs of the build have been read is a matter of what happens after the page is shown,
// which a page drawn once cannot show: the result asks in an effect. So the state is carried between
// server renders and the effect is run by hand, the way a browser runs it once the page is on screen,
// as in CompareDeployedBehavior.test.tsx (testing/hookSlots.ts).
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => (active ? active.state(initial) : react.useState(initial)),
    useEffect: (effect: EffectCallback, deps?: DependencyList) => (active ? active.effect(effect, deps) : react.useEffect(effect, deps)),
  }
})

describe('reading the packs of the build', () => {
  const mineOf = () => model([node('api', 'service')])
  /** A design whose list names the component-design pack: two of its components write one state held in memory. */
  const otherOf = () =>
    model(
      [node('writer1', 'component'), node('held', 'inMemoryState'), node('writer2', 'component')],
      [edge('writer1', 'held', { interaction: 'writes' }), edge('writer2', 'held', { interaction: 'writes' })],
      [],
      [{ id: core.id, version: core.version }, { id: 'component-design' }],
    )

  /** Each test reads the result and its registry afresh, so no one depends on having run before another: a page of its own reads the packs of the build for itself. */
  async function openComparison(mine: Model, other: Model) {
    vi.resetModules()
    const [{ ComparisonResult: Fresh }, { packRegistry }] = await Promise.all([
      import('./ComparisonResult.tsx'),
      import('../packs/appRegistry.ts'),
    ])
    const state = hookSlots()

    function Panel() {
      state.reset()
      active = state
      try {
        return Fresh({ mine, other, packs: [core], otherName: 'The proposal' })
      } finally {
        active = undefined
      }
    }

    return {
      registry: packRegistry,
      draw: () => renderToStaticMarkup(<Panel />),
      /** Runs what the draw registered, the way a browser runs an effect once the page is shown. */
      shown: () => state.commit(),
      close: () => state.dispose(),
    }
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('holds a read of the packs that comes to nothing, and stands on what it can name', async () => {
    let refuse: ((why: unknown) => void) | undefined
    const shown = await openComparison(mineOf(), otherOf())
    const asked = vi.spyOn(shown.registry, 'whenLoaded').mockImplementation(
      () => new Promise((_resolve, reject) => { refuse = reject }),
    )
    expect(shown.draw()).not.toContain('What happens when both write this state at once?')
    shown.shown()
    expect(asked).toHaveBeenCalledOnce()
    refuse!(new Error('the packs of the build could not be read'))
    await new Promise((resolve) => setTimeout(resolve, 0))

    // The page is not shaken by a read that comes to nothing: the comparison is still said...
    const shaken = shown.draw()
    expect(shaken).toContain('Settled by The proposal')
    expect(shaken).toContain('Asked by both designs')
    // ...and it stands on what this drawing can name, which is core alone: what core asks is still said,
    // and no question of the pack the other design runs with has joined.
    expect(shaken).toContain('What happens when the downstream hangs?')
    expect(shaken).not.toContain('What happens when both write this state at once?')
    shown.close()
  })

  it('says the other design again once the packs of the build have been read', async () => {
    const shown = await openComparison(mineOf(), otherOf())
    const asked = vi.spyOn(shown.registry, 'whenLoaded')
    // Before the packs of the build are in, the other design's pack is not among them: core is asked
    // about the writes, and the pack's own question is not.
    const first = shown.draw()
    expect(first).toContain('What happens when the downstream hangs?')
    expect(first).not.toContain('What happens when both write this state at once?')
    shown.shown()
    expect(asked).toHaveBeenCalledOnce()

    const said = await vi.waitFor(() => {
      const page = shown.draw()
      expect(page).toContain('What happens when both write this state at once?')
      return page
    }, { interval: 5 })
    // The comparison is said again with what the read brought in: the question the pack asks is added under the other design's name.
    expect(said).toMatch(/Added by The proposal[^]*?What happens when both write this state at once\?/)
    shown.close()
  })
})
