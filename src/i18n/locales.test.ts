import { describe, expect, it } from 'vitest'
import { isLocale, resolveLocale, stripLang } from './locales.ts'

describe('the locale a page starts in', () => {
  it('lets a supported query value win, then the stored preference, then English', () => {
    expect(resolveLocale('?lang=es', 'en')).toBe('es')
    expect(resolveLocale('?lang=en', 'es')).toBe('en')
    expect(resolveLocale('?utm=chat', 'es')).toBe('es')
    expect(resolveLocale('', 'es')).toBe('es')
    expect(resolveLocale('', undefined)).toBe('en')
  })

  it('ignores an unsupported query value without falling back to the browser language', () => {
    expect(resolveLocale('?lang=fr', 'es')).toBe('es')
    expect(resolveLocale('?lang=fr', 'en')).toBe('en')
    expect(resolveLocale('?lang=', undefined)).toBe('en')
  })

  it('ignores an unknown or damaged stored value', () => {
    expect(resolveLocale('', 'fr')).toBe('en')
    expect(resolveLocale('', 3)).toBe('en')
    expect(resolveLocale('', { locale: 'es' })).toBe('en')
    expect(isLocale('es')).toBe(true)
    expect(isLocale('fr')).toBe(false)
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
