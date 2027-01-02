import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { textWidth } from '../../../src/model/text.ts'
import { expect, it } from 'vitest'
import { CARD_FONT, CARD_MEASURE, drawableText, fontFile } from './fonts.ts'

it('finds the committed font beside the service, and no other is there for the card', () => {
  expect(CARD_FONT).toEqual({ family: 'Noto Sans', file: 'NotoSans-Regular.ttf' })
  expect(existsSync(fontFile())).toBe(true)
  expect(existsSync(resolve(import.meta.dirname, '../../fonts/NotoSansArabic-Regular.ttf'))).toBe(false)
})

it('keeps what Noto Sans can draw, across the alphabets it holds', () => {
  expect(drawableText('Payments API · orders “v2” — 10× faster…')).toBe('Payments API · orders “v2” — 10× faster…')
  expect(drawableText('Café Żółć ΩμέγяChicago')).toBe('Café Żółć ΩμέγяChicago')
})

it('leaves out what Noto Sans cannot draw, so no empty box stands in its place', () => {
  expect(drawableText('सेवा API خدمة 订单 🎉')).toBe(' API   ')
  expect(drawableText('a→b')).toBe('ab')
  expect(drawableText('\uD800')).toBe('')
})

it('drops control characters and opens a non-breaking space', () => {
  expect(drawableText('tab\tand\u00a0nbsp')).toBe('taband nbsp')
  expect(drawableText('one\rtwo')).toBe('onetwo')
})

it('measures a little wider than the editor does, for the characters Noto Sans draws wider', () => {
  expect(CARD_MEASURE('Service 11', 13)).toBeCloseTo(textWidth('Service 11', 13) * 1.08)
  expect(CARD_MEASURE('', 13)).toBe(0)
})
