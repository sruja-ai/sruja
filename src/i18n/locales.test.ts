import { describe, expect, it } from 'vitest'
import { isLocale, stripLang } from './locales.ts'

describe('the locales the pilot supports', () => {
  it('answers for its two tags and nothing else', () => {
    expect(isLocale('es')).toBe(true)
    expect(isLocale('en')).toBe(true)
    expect(isLocale('fr')).toBe(false)
    expect(isLocale(3)).toBe(false)
    expect(isLocale({ locale: 'es' })).toBe(false)
  })
})

describe('the one-time language query', () => {
  it('removes only lang and keeps the other parameters in order', () => {
    expect(stripLang('?lang=es')).toBe('')
    expect(stripLang('?lang=es&utm=chat&system=s1')).toBe('?utm=chat&system=s1')
    expect(stripLang('?utm=chat&lang=es&x=1')).toBe('?utm=chat&x=1')
    expect(stripLang('?utm=chat')).toBe('?utm=chat')
    expect(stripLang('')).toBe('')
  })
})
