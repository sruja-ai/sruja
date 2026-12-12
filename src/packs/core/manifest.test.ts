import { describe, expect, it } from 'vitest'
import { defaultProps } from '../../model/defaults.ts'
import { model, node } from '../../testing/fixtures.ts'
import { coreFindings } from '../../testing/fixtures.ts'
import { suggestionsFor } from '../resolve.ts'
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
