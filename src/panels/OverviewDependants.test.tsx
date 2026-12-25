import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'

const loaded = vi.hoisted(() => vi.fn())
vi.mock('./DependantSystems.tsx', () => {
  loaded()
  return { DependantSystems: () => null }
})
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

afterEach(() => vi.unstubAllEnvs())

it.each([
  [undefined, 0],
  ['0', 0],
  ['1', 1],
])('with the build switch at %s, the Overview fetches the part %i times', async (value, times) => {
  vi.stubEnv('VITE_DEPENDANTS', value)
  vi.resetModules()
  loaded.mockClear()
  const entries = new Map<string, string>()
  const { useDiagrams, useDiagramStorage } = await import('../state/diagrams.ts')
  const { SystemOverview } = await import('./SystemOverview.tsx')
  useDiagramStorage({ getItem: (key) => entries.get(key) ?? null, setItem: (key, text) => void entries.set(key, text), removeItem: (key) => void entries.delete(key) })
  await useDiagrams.getState().create('Orders')
  expect(renderToStaticMarkup(<SystemOverview />)).toContain('Key journeys')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(loaded).toHaveBeenCalledTimes(times)
})
