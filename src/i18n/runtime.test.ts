import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installCatalog, loadCatalog, resetCatalogs, translate } from './catalog.ts'
import type { Messages } from './catalog.ts'
import { enMessages } from './messages.en.ts'
import { esMessages } from './messages.es.ts'

beforeEach(() => {
  resetCatalogs()
  installCatalog('en', enMessages)
})

afterEach(() => {
  resetCatalogs()
  installCatalog('en', enMessages)
})

describe('installed catalogs', () => {
  it('translates in the active locale and falls back to the retained English catalog', () => {
    installCatalog('en', enMessages)
    installCatalog('es', { 'empty.addBlock': 'Añadir un bloque' } as unknown as Messages)

    expect(translate('es', 'empty.addBlock')).toBe('Añadir un bloque')
    expect(translate('es', 'canvasAdd.addBlock')).toBe('Add a block')
    expect(translate('en', 'empty.addBlock')).toBe('Add a block')
  })

  it('shows the key rather than throwing when neither catalog has a message', () => {
    installCatalog('en', enMessages)

    expect(translate('es', 'not.in.catalog' as Parameters<typeof translate>[1])).toBe('not.in.catalog')
    expect(translate('es', 'empty.addBlock')).toBe('Add a block')
  })

  it('interpolates with values in the active locale', () => {
    installCatalog('en', enMessages)
    installCatalog('es', esMessages)

    expect(translate('en', 'quickAdd.noMatch', { query: 'x' })).toBe('No block matches "x".')
    expect(translate('es', 'quickAdd.noMatch', { query: 'x' })).toBe('Ningún bloque coincide con "x".')
  })
})

describe('lazy catalog loading', () => {
  const loaders = (over: Partial<Record<'en' | 'es', () => Promise<Messages>>> = {}) => ({
    en: () => Promise.resolve(enMessages),
    es: () => Promise.resolve(esMessages),
    ...over,
  })

  it('loads English alone for English visitors', async () => {
    resetCatalogs()
    const asked: string[] = []
    await loadCatalog('en', {
      en: () => { asked.push('en'); return Promise.resolve(enMessages) },
      es: () => { asked.push('es'); return Promise.resolve(esMessages) },
    })

    expect(asked).toEqual(['en'])
    expect(translate('en', 'empty.addBlock')).toBe('Add a block')
  })

  it('loads Spanish as required and English in parallel as the fallback', async () => {
    resetCatalogs()
    await loadCatalog('es', loaders())
    // The fallback installs whenever it lands, so give its own turn of the clock a moment before asking for it.
    await new Promise((done) => setTimeout(done, 0))

    expect(translate('es', 'empty.addBlock')).toBe('Añadir un bloque')
    expect(translate('es', 'canvasAdd.addBlock')).toBe('Añadir un bloque')
    expect(translate('en', 'empty.addBlock')).toBe('Add a block')
  })

  it('mounts Spanish even when the English fallback never answers', async () => {
    resetCatalogs()
    await loadCatalog('es', { en: () => new Promise<Messages>(() => undefined), es: () => Promise.resolve(esMessages) })

    expect(translate('es', 'empty.addBlock')).toBe('Añadir un bloque')
    expect(translate('es', 'startup.unloaded.reload')).toBe('Volver a cargar')
  })

  it('still mounts Spanish when the optional English fallback fails', async () => {
    resetCatalogs()
    await loadCatalog('es', loaders({ en: () => Promise.reject(new Error('en missing')) }))

    expect(translate('es', 'empty.addBlock')).toBe('Añadir un bloque')
    expect(translate('es', 'not.in.catalog' as Parameters<typeof translate>[1])).toBe('not.in.catalog')
  })

  it('fails a Spanish boot when the Spanish catalog fails to load', async () => {
    resetCatalogs()
    await expect(loadCatalog('es', loaders({ es: () => Promise.reject(new Error('es missing')) }))).rejects.toThrow('es missing')
  })
})
