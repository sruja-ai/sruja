import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { webReview } from './webReview.ts'

const source = () => ({
  ...model([{ ...node('api', 'service', { instances: 1 }), notes: 'private note' }, node('db', 'database')], [edge('api', 'db')]),
  externalLinks: [{ url: 'https://private.example' }],
})
const patch = { patchVersion: 1, operations: [{ op: 'update', target: 'block', id: 'api', changes: { name: 'Updated API' } }] }

it('offers only an untrusted, read-only open diagram and a bounded patch preview', async () => {
  const drawing = source()
  const original = structuredClone(drawing)
  const tools = webReview(drawing, () => true)
  expect(tools.map(tool => tool.name)).toEqual(['review_open', 'review_preview'])
  const opened = await tools[0]!.execute({})
  expect(opened.trust).toContain('untrusted')
  expect(opened.blocks).toHaveLength(2)
  expect(opened.connections).toHaveLength(1)
  expect(opened.questions).toContainEqual(expect.objectContaining({ targets: ['db'], ruleId: 'core-db-no-replica' }))
  expect(JSON.stringify(opened)).not.toContain('private')
  const result = await tools[1]!.execute({ baseRevision: opened.revision, proposal: patch })
  expect(result.changed).toMatchObject({ blocksChanged: ['api'] })
  expect(result.applied).toBe(false)
  expect(drawing).toEqual(original)
  expect(await tools[1]!.execute({ baseRevision: 'old', proposal: patch })).toMatchObject({ code: 'stale_revision' })
  expect(await tools[1]!.execute({ baseRevision: opened.revision, proposal: { operations: [], patchVersion: 99 } })).toMatchObject({ code: 'input_error' })
})

it('refuses a stale callback even if the browser retains the tool', async () => {
  let active = true
  const tools = webReview(source(), () => active)
  const { revision } = await tools[0]!.execute({})
  const pending = tools[1]!.execute({ baseRevision: revision, proposal: patch })
  active = false
  expect(await pending).toMatchObject({ code: 'stale_revision' })
  expect(await tools[0]!.execute({})).toMatchObject({ code: 'stale_revision' })
})

it('refuses hidden field guesses and replacements without disclosing property names', async () => {
  const tools = webReview(source(), () => true)
  const { revision } = await tools[0]!.execute({})
  for (const operations of [
    [{ op: 'update', target: 'block', id: 'api', changes: { notes: 'private note' } }],
    [{ op: 'update', target: 'block', id: 'api', changes: { props: { instances: 1 } } }],
    [{ op: 'update', target: 'block', id: 'api', removeProps: ['instances'] }],
    [{ op: 'remove', target: 'block', id: 'api' }, { op: 'add', target: 'block', value: { id: 'api', type: 'service', name: 'api' } }],
  ]) {
    const reply = await tools[1]!.execute({ baseRevision: revision, proposal: { patchVersion: 1, operations } })
    expect(reply).toMatchObject({ code: 'input_error' })
    expect(JSON.stringify(reply)).not.toMatch(/instances|private note|notes/)
  }
})
