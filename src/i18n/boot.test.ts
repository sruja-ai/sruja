import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Locale } from './locales.ts'
import { resetCatalogs } from './catalog.ts'
import { installCatalog } from './catalog.ts'
import { persistLocalePref, queryLocale, resolveBoot, storedLocale, switchLocale } from './boot.ts'
import { enMessages } from './messages.en.ts'
import { esMessages } from './messages.es.ts'
import { useUi } from '../state/ui.ts'

const storageWith = (value: unknown) => {
  const kept = value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value)
  return { getItem: (key: string) => (key === 'sruja' ? kept : null) }
}

beforeEach(() => {
  resetCatalogs()
  installCatalog('en', enMessages)
  useUi.setState({ locale: 'en', toasts: [] })
})

afterEach(() => {
  resetCatalogs()
  installCatalog('en', enMessages)
  useUi.setState({ locale: 'en', toasts: [] })
})

describe('reading the boot locale', () => {
  it('reads only supported query values', () => {
    expect(queryLocale('?lang=es')).toBe('es')
    expect(queryLocale('?utm=x&lang=en')).toBe('en')
    expect(queryLocale('?lang=fr')).toBe(null)
    expect(queryLocale('')).toBe(null)
  })

  it('reads a supported stored preference and ignores malformed or unavailable storage', () => {
    expect(storedLocale(storageWith({ prefs: { locale: 'es' } }))).toBe('es')
    expect(storedLocale(storageWith({ prefs: { locale: 'fr' } }))).toBeUndefined()
    expect(storedLocale(storageWith('not json'))).toBeUndefined()
    expect(storedLocale(storageWith({ prefs: 'broken' }))).toBeUndefined()
    expect(storedLocale(storageWith({}))).toBeUndefined()
    expect(storedLocale(null)).toBeUndefined()
    expect(
      storedLocale({
        getItem: () => {
          throw new Error('blocked')
        },
      }),
    ).toBeUndefined()
  })

  it('lets the query win, then the stored preference, then English', () => {
    expect(resolveBoot('?lang=es', storageWith({ prefs: { locale: 'en' } }))).toEqual({ locale: 'es', fromQuery: true })
    expect(resolveBoot('?lang=en', storageWith({ prefs: { locale: 'es' } }))).toEqual({ locale: 'en', fromQuery: true })
    expect(resolveBoot('?utm=x', storageWith({ prefs: { locale: 'es' } }))).toEqual({ locale: 'es', fromQuery: false })
    expect(resolveBoot('', null)).toEqual({ locale: 'en', fromQuery: false })
  })
})

describe('keeping an explicit boot choice', () => {
  it('merges locale into the saved preferences without changing diagrams or other fields', () => {
    const written: string[] = []
    const record = { version: 3, open: 'd1', prefs: { theme: 'dark' }, diagrams: [{ id: 'd1', name: 'Orders', model: { nodes: [] } }], systems: {} }
    const storage = {
      getItem: () => JSON.stringify(record),
      setItem: (_key: string, value: string) => void written.push(value),
    }

    expect(persistLocalePref(storage, 'es')).toBe(true)
    const saved = JSON.parse(written[0]!)
    expect(saved.prefs).toEqual({ theme: 'dark', locale: 'es' })
    expect(saved.diagrams).toEqual(record.diagrams)
    expect(saved.open).toBe('d1')
  })

  it('starts a first record for an explicit choice, and refuses damaged storage or none', () => {
    expect(persistLocalePref(null, 'es')).toBe(false)
    const written: string[] = []
    expect(persistLocalePref({ getItem: () => null, setItem: (_key, value) => void written.push(value) }, 'es')).toBe(true)
    const started = JSON.parse(written[0]!)
    expect(started).toEqual({ version: 3, open: null, prefs: { locale: 'es' }, diagrams: [], systems: {} })
    expect(persistLocalePref({ getItem: () => 'not json', setItem: () => undefined }, 'es')).toBe(false)
  })

  it('lets the newest choice stand when an older load lands late', async () => {
    let release!: () => void
    const gate = new Promise<void>((done) => {
      release = done
    })
    const applied: Locale[] = []
    const deps = {
      apply: (locale: Locale) => {
        applied.push(locale)
        useUi.setState({ locale })
      },
      notify: () => undefined,
    }
    const pending = switchLocale('es', { load: () => gate.then(() => installCatalog('es', esMessages)), ...deps })

    // Choosing the language already on show is a choice all the same: it stands aside the older load.
    expect(await switchLocale('en', { load: async () => undefined, ...deps })).toBe(true)
    release()
    expect(await pending).toBe(false)
    expect(useUi.getState().locale).toBe('en')
    expect(applied).toEqual([])
  })
})

describe('switching language at runtime', () => {
  it('updates the locale and announces the switch in the new language without changing the address', async () => {
    const applied: string[] = []
    const said: string[] = []
    const ok = await switchLocale('es', {
      load: async () => installCatalog('es', esMessages),
      apply: (locale) => {
        applied.push(locale)
        useUi.setState({ locale })
      },
      notify: (_tone, message) => void said.push(message),
    })

    expect(ok).toBe(true)
    expect(applied).toEqual(['es'])
    expect(useUi.getState().locale).toBe('es')
    expect(said).toEqual(['Idioma cambiado'])
  })

  it('keeps the current language and reports a failed load in that language', async () => {
    const applied: string[] = []
    const said: { tone: string; message: string }[] = []
    const ok = await switchLocale('es', {
      load: async () => {
        throw new Error('chunk did not arrive')
      },
      apply: (locale) => void applied.push(locale),
      notify: (tone, message) => void said.push({ tone, message }),
    })

    expect(ok).toBe(false)
    expect(applied).toEqual([])
    expect(useUi.getState().locale).toBe('en')
    expect(said).toEqual([{ tone: 'error', message: 'Could not change the language. Try again.' }])
  })

  it('changes the document language and says so under the app wiring, without writing the address', async () => {
    resetCatalogs()
    const documentElement = { lang: 'en' }
    const replaced: unknown[][] = []
    vi.stubGlobal('document', { documentElement })
    vi.stubGlobal('history', { state: null, replaceState: (...args: unknown[]) => void replaced.push(args) })
    vi.stubGlobal('location', { pathname: '/', search: '?utm=chat', hash: '#old' })
    try {
      const ok = await switchLocale('es')

      expect(ok).toBe(true)
      expect(useUi.getState().locale).toBe('es')
      expect(documentElement.lang).toBe('es')
      expect(useUi.getState().toasts.at(-1)).toMatchObject({ tone: 'info', message: 'Idioma cambiado' })
      // The language lives in the browser preference, never in the address.
      expect(replaced).toEqual([])
    } finally {
      vi.unstubAllGlobals()
      resetCatalogs()
      installCatalog('en', enMessages)
      useUi.setState({ locale: 'en', toasts: [] })
    }
  })
})
