import { expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { codeQuestion, codeSubjects } from './codeCheck.ts'

it('fits a linked check in the Ask question and requests a read-only answer', () => {
  const question = codeQuestion(crypto.randomUUID(), true)
  expect(question.length).toBeLessThanOrEqual(1000)
  expect(question).toContain('kind "answer"')
  expect(question).toContain('inconclusive')
  expect(question).toContain('read only')
})

it('only includes the selected connection and endpoint names in the manual prompt', () => {
  const drawing = model([
    { ...node('a', 'service'), name: 'Web', notes: 'private' },
    { ...node('b', 'database'), name: 'Store', props: { private: true } },
  ], [{ ...edge('a', 'b', { timeoutMs: 60000 }, 'upload'), evidence: { '': { origin: 'inferred', actor: 'private' } } }])
  const upload = codeSubjects(drawing).find(item => item.id === 'upload')
  expect(upload?.context).toMatchObject({ from: { name: 'Web' }, to: { name: 'Store' }, props: { timeoutMs: 60000 } })
  expect(JSON.stringify(upload)).not.toContain('private')
})
