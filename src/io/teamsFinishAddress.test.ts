import { afterEach, expect, it, vi } from 'vitest'
import { followPageLinks } from './startup.ts'

const ID = 'AbCdEfGh12345678'
const HASH = `#teams-finish=1&link=${ID}&code=abc&state=${ID}.c.22222222-2222-4222-8222-222222222222`

afterEach(() => {
  vi.unstubAllEnvs()
  vi.doUnmock('./teamsFinishAddress.ts')
  vi.doUnmock('./linkTeams.ts')
  vi.resetModules()
})

it('takes the code out of the address, then finishes', async () => {
  vi.stubEnv('VITE_TEAMS_NOTIFY', '1')
  const steps: string[] = []
  vi.doMock('./linkTeams.ts', () => ({ completeTeamsHandoff: async () => { steps.push('finished'); return { kind: 'bound' } } }))
  expect(await followPageLinks({ hash: HASH, search: '' }, () => steps.push('cleared'))).toEqual({ talk: false, opened: false, teams: { kind: 'bound' } })
  expect(steps).toEqual(['cleared', 'finished'])
})

it('still opens the page, and keeps the address, when the Teams part does not load', async () => {
  vi.stubEnv('VITE_TEAMS_NOTIFY', '1')
  vi.doMock('./teamsFinishAddress.ts', () => { throw new Error('offline') })
  const clear = vi.fn()
  expect((await followPageLinks({ hash: HASH, search: '' }, clear)).teams).toBeUndefined()
  expect(clear).not.toHaveBeenCalled()
})

it('ignores the address with the flag off', async () => {
  const clear = vi.fn()
  expect((await followPageLinks({ hash: HASH, search: '' }, clear)).teams).toBeUndefined()
  expect(clear).not.toHaveBeenCalled()
})
