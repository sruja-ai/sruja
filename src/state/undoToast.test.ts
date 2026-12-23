import { beforeEach, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { toastWithUndo } from './undoToast.ts'

const messages = () => useUi.getState().toasts.map((toast) => toast.message)
const named = (name: string) => useDiagram.getState().updateBlock('a', { name })
const nameNow = () => useDiagram.getState().model.nodes[0]?.name

beforeEach(async () => {
  useUi.setState({ toasts: [] })
  await useDiagram.getState().replace(model([node('a', 'service')]))
})

it('undoes the change it is about', () => {
  const before = nameNow()
  named('Orders')
  toastWithUndo('Renamed.')
  useUi.getState().toasts[0]!.action!.run()
  expect(nameNow()).toBe(before)
  expect(messages()).toEqual([])
})

it('goes when the diagram changes again, so it cannot undo the later change', () => {
  named('Orders')
  toastWithUndo('Renamed.')
  named('Orders')
  expect(messages()).toEqual(['Renamed.'])
  named('Billing')
  expect(messages()).toEqual([])
})
