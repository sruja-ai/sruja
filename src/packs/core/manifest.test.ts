import { describe, expect, it } from 'vitest'
import { defaultProps } from '../../model/defaults.ts'
import { model, node } from '../../testing/fixtures.ts'
import { coreFindings } from '../../testing/fixtures.ts'
import { blockSummary } from '../../model/summary.ts'
import { isKindOf, searchPalette, suggestionsFor } from '../resolve.ts'
import { core } from './manifest.ts'

/*
 * Every system has someone who uses it, and a diagram that cannot show them has nowhere for its
 * first connection to start. Core has a block for a person, outside the system and with nothing
 * of its own to ask about.
 */
describe('the user block', () => {
  const user = core.palette.find((entry) => entry.type === 'user')

  it('is a person outside the system, with no properties of its own', () => {
    expect(user).toMatchObject({ label: 'User', tags: ['outside'] })
    expect(user?.extends).toBeUndefined()
    expect(defaultProps([core], 'user')).toEqual({})
  })

  it('is asked nothing on its own', () => {
    expect(coreFindings(model([node('patient', 'user')]))).toEqual([])
  })

  it('suggests where a person enters the system: its load balancer first, then a service', () => {
    expect(suggestionsFor([core], 'user').map((next) => next.type)).toEqual(['loadBalancer', 'service'])
  })
})

describe('the client app block', () => {
  const client = core.palette.find((entry) => entry.type === 'client')

  it('is a program on a person\'s own device: outside the system, with nothing to ask about it', () => {
    expect(client).toMatchObject({ category: 'Clients', tags: ['outside'], defaults: {}, props: [] })
    expect(defaultProps([core], 'client')).toEqual({})
    expect(coreFindings(model([node('phone', 'client')], []))).toEqual([])
  })

  it('is found by what a person would type', () => {
    for (const word of ['app', 'client', 'phone', 'browser']) expect(searchPalette([core], word).map((entry) => entry.type)).toContain('client')
  })
})

describe('the job block', () => {
  const job = core.palette.find((entry) => entry.type === 'job')

  it('is work that starts from a clock or a trigger, and is not a service', () => {
    expect(job).toMatchObject({ category: 'Compute', defaults: { restartable: false, watched: false } })
    expect(defaultProps([core], 'job')).toEqual({ restartable: false, watched: false })
    expect(isKindOf([core], 'job', 'service')).toBe(false)
  })

  it('says under its name what has been decided about it', () => {
    expect(blockSummary([core], 'job', {})).toBe('')
    expect(blockSummary([core], 'job', { restartable: true })).toBe('can start again')
    expect(blockSummary([core], 'job', { restartable: true, watched: true })).toBe('can start again · watched')
  })
})

describe('the file store block', () => {
  const files = core.palette.find((entry) => entry.type === 'fileStore')

  it('keeps files, not rows: a store, but not a database to the rules', () => {
    expect(files).toMatchObject({ category: 'Data', tags: ['stores-data', 'stores-files'], defaults: { copies: 1, rebuildable: false } })
    expect(isKindOf([core], 'fileStore', 'database')).toBe(false)
  })

  it('says under its name how many copies there are, and whether it can be made again', () => {
    expect(blockSummary([core], 'fileStore', {})).toBe('1 copy')
    expect(blockSummary([core], 'fileStore', { copies: 3 })).toBe('3 copies')
    expect(blockSummary([core], 'fileStore', { copies: 3, rebuildable: true })).toBe('3 copies · can be made again')
  })
})

