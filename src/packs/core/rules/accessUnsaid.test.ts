import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-access-unsaid'

describe(rule, () => {
  it('asks who is allowed to call the block the outside reaches directly, while nothing says', () => {
    const findings = askedBy(rule, model(
      [node('visitor', 'user'), node('api', 'service'), node('other', 'service')],
      [edge('visitor', 'api'), edge('other', 'api')],
    ))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['warn', 'api']])
  })

  it('is quiet once the access is said, and asks nothing of a call from inside the system', () => {
    expect(askedBy(rule, model(
      [node('visitor', 'user'), node('api', 'service', { access: 'account' })],
      [edge('visitor', 'api')],
    ))).toEqual([])
    expect(askedBy(rule, model(
      [node('web', 'service'), node('api', 'service')],
      [edge('web', 'api')],
    ))).toEqual([])
    // The person's own app is not a door of the system: nothing is asked of it, whatever it is reached by.
    expect(askedBy(rule, model(
      [node('visitor', 'user'), node('phone', 'client', { access: 'account' }), node('api', 'service')],
      [edge('visitor', 'phone'), edge('phone', 'api')],
    )).map((f) => f.targetId)).toEqual(['api'])
  })

  it('goes past a block that cannot answer, to the first one that can', () => {
    // A load balancer has no "Who may call it", so the door question is for the service behind it.
    expect(askedBy(rule, model(
      [node('visitor', 'user'), node('lb', 'loadBalancer'), node('api', 'service')],
      [edge('visitor', 'lb'), edge('lb', 'api')],
    )).map((f) => f.targetId)).toEqual(['api'])
    // The walk stops at that first door: a store further in is not asked.
    expect(askedBy(rule, model(
      [node('visitor', 'user'), node('lb', 'loadBalancer'), node('api', 'service'), node('db', 'database')],
      [edge('visitor', 'lb'), edge('lb', 'api'), edge('api', 'db')],
    )).map((f) => f.targetId)).toEqual(['api'])
    // Several services behind one balancer are each a door.
    expect(askedBy(rule, model(
      [node('visitor', 'user'), node('lb', 'loadBalancer'), node('api', 'service'), node('admin', 'service')],
      [edge('visitor', 'lb'), edge('lb', 'api'), edge('lb', 'admin')],
    )).map((f) => f.targetId).toSorted()).toEqual(['admin', 'api'])
  })

  it('asks nothing when no block on the way in can answer', () => {
    // A job has no "Who may call it", and nothing sits behind it to take the question.
    expect(askedBy(rule, model(
      [node('caller', 'externalSystem'), node('nightly', 'job')],
      [edge('caller', 'nightly')],
    ))).toEqual([])
  })
})
