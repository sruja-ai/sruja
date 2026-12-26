import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import type { Policy } from '../rules/policyFormat.ts'
import { model, node } from '../testing/fixtures.ts'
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
