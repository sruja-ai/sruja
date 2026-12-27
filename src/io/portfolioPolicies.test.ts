import { describe, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { portfolioPolicies } from './portfolioPolicies.ts'

const policy = (version: string, name = 'Recovery'): Policy => ({
  schemaVersion: 1,
  id: 'risk',
  name,
  version,
  description: '',
  maintainer: 'Risk',
  rules: [{ id: 'owner', appliesTo: ['database'], severity: 'warn', question: 'Who?', why: 'Route it.' }],
})
const diagram = (policies: Policy[]) => ({ ...model([node('db', 'database')]), policies })

describe('portfolioPolicies', () => {
  it('counts each id and version across diagrams and sorts version rows', () => {
    expect(portfolioPolicies([
      diagram([policy('2')]),
      diagram([policy('1')]),
      diagram([policy('2')]),
    ])).toEqual([
      { id: 'risk', name: 'Recovery', version: '1', diagrams: 1, conflict: false },
      { id: 'risk', name: 'Recovery', version: '2', diagrams: 2, conflict: false },
    ])
  })

  it('flags a same-version definition edit even when ID and version stay unchanged', () => {
    expect(portfolioPolicies([diagram([policy('1')]), diagram([policy('1', 'Recovery v2')])])).toEqual([
      { id: 'risk', name: 'Recovery', version: '1', diagrams: 2, conflict: true },
    ])
  })
})
