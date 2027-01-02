import { expect, it } from 'vitest'
import { bareCardPng } from './stock.ts'
import { answerCard } from './worker.ts'

it('is the stock card drawn with no title and no author, as the worker draws it', async () => {
  const answer = await answerCard({ stock: true })
  if (!answer.ok) throw new Error(answer.reason)
  expect(Buffer.from(answer.png, 'base64').equals(bareCardPng())).toBe(true)
  expect(bareCardPng().readUInt32BE(16)).toBe(1200)
  expect(bareCardPng().readUInt32BE(20)).toBe(630)
  // A copy each time, so no caller can change the picture for the next one.
  expect(bareCardPng()).not.toBe(bareCardPng())
})
