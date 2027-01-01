import { describe, expect, it } from 'vitest'
import { parseMessage } from './format.ts'
import { historyEnMessages, historyEsMessages } from './historyMessages.ts'
import { enMessages as startupEnMessages } from './messages.en.ts'
import { esMessages as startupEsMessages } from './messages.es.ts'

// Text that loads later with its dialog follows the same rules as the text loaded at startup.
const enMessages = { ...startupEnMessages, ...historyEnMessages }
const esMessages = { ...startupEsMessages, ...historyEsMessages }

type Part = ReturnType<typeof parseMessage>[number]

/** Every value and every expression a message uses, walked through its parsed parts. */
function signature(source: string) {
  const values = new Map<string, string>()
  const types = new Map<string, string>()
  const cases = new Map<string, string[]>()
  const walk = (parts: readonly Part[]) => {
    for (const part of parts) {
      if (typeof part === 'string') continue
      if (part.type === 'arg') {
        values.set(part.name, 'arg')
        continue
      }
      types.set(part.name, part.type)
      // Plural categories belong to each locale's grammar and are checked by the plural test; select branches are meaning.
      if (part.type === 'select') cases.set(part.name, Object.keys(part.options).toSorted())
      for (const branch of Object.values(part.options)) walk(branch)
    }
  }
  walk(parseMessage(source))
  return {
    values: Object.fromEntries([...values].toSorted()),
    types: Object.fromEntries([...types].toSorted()),
    cases: Object.fromEntries([...cases].toSorted()),
  }
}

const keys = Object.keys(enMessages).toSorted()

describe('the English and Spanish catalogs', () => {
  it('have the same keys and every message is non-empty', () => {
    expect(Object.keys(esMessages).toSorted()).toEqual(keys)
    for (const key of keys) {
      expect(enMessages[key as keyof typeof enMessages].trim(), key).not.toBe('')
      expect(esMessages[key as keyof typeof esMessages].trim(), key).not.toBe('')
    }
  })

  it('use dotted semantic keys, never English sentences', () => {
    for (const key of keys) {
      expect(key).toMatch(/^[a-z][a-zA-Z]*(\.[a-zA-Z]+)+$/)
    }
  })

  it('every message compiles and uses the same variables, expression types and select cases', () => {
    for (const key of keys) {
      const en = signature(enMessages[key as keyof typeof enMessages])
      const es = signature(esMessages[key as keyof typeof esMessages])
      expect(() => parseMessage(enMessages[key as keyof typeof enMessages]), key).not.toThrow()
      expect(() => parseMessage(esMessages[key as keyof typeof esMessages]), key).not.toThrow()
      expect(es.values, key).toEqual(en.values)
      expect(es.types, key).toEqual(en.types)
      if (en.types && Object.keys(en.types).length > 0) expect(es.cases, key).toEqual(en.cases)
      for (const source of [enMessages[key as keyof typeof enMessages], esMessages[key as keyof typeof esMessages]]) {
        for (const match of source.matchAll(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g)) {
          expect(en.values, `${key} placeholder`).toHaveProperty(match[1]!)
        }
      }
    }
  })

  it('provides every plural category its own locale needs, with other required', () => {
    const categoriesOf: Record<string, string[]> = { en: new Intl.PluralRules('en').resolvedOptions().pluralCategories, es: new Intl.PluralRules('es').resolvedOptions().pluralCategories }
    for (const [locale, catalog] of [['en', enMessages], ['es', esMessages]] as const) {
      for (const key of keys) {
        const source = catalog[key as keyof typeof catalog]
        const walk = (parts: readonly Part[]) => {
          for (const part of parts) {
            if (typeof part === 'string') continue
            if (part.type === 'plural') {
              expect(part.options, `${key} in ${locale}`).toHaveProperty('other')
              for (const category of categoriesOf[locale]!) expect(part.options, `${key} in ${locale}`).toHaveProperty(category)
            }
            if (part.type === 'plural' || part.type === 'select') {
              for (const branch of Object.values(part.options)) walk(branch)
            }
          }
        }
        walk(parseMessage(source))
        expect(categoriesOf[locale]!.length, locale).toBeGreaterThan(0)
      }
    }
  })

  it('keeps every placeholder and select branch name the same between locales', () => {
    for (const key of keys) {
      const names = (source: string) => [...source.matchAll(/\{([a-zA-Z][a-zA-Z0-9]*)(?:,|\})/g)].map((match) => match[1]).toSorted()
      expect(names(esMessages[key as keyof typeof esMessages]), key).toEqual(names(enMessages[key as keyof typeof enMessages]))
    }
  })
})
