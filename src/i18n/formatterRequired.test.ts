import { afterEach, describe, expect, it } from 'vitest'
import { formatterAskIs, loadCatalog, rememberFormatter, resetCatalogs, translate } from './catalog.ts'
import { formatMessage } from './format.ts'
import { enMessages } from './messages.en.ts'
import { esMessages } from './messages.es.ts'

const loaders = {
  en: () => Promise.resolve(enMessages),
  es: () => Promise.resolve(esMessages),
}

afterEach(() => {
  resetCatalogs()
  rememberFormatter(formatMessage)
  // The next ask goes to the browser again.
  formatterAskIs(() => import('./format.ts').then((module) => module.formatMessage))
})

describe('the formatter is required before the app mounts', () => {
  it('holds an English start when the formatter does not arrive', async () => {
    resetCatalogs()
    rememberFormatter(null)
    formatterAskIs(() => Promise.reject(new Error('the formatter did not arrive')))

    await expect(loadCatalog('en', loaders)).rejects.toThrow('the formatter did not arrive')
  })

  it('holds a Spanish start too, whose own catalog is otherwise in hand', async () => {
    resetCatalogs()
    rememberFormatter(null)
    formatterAskIs(() => Promise.reject(new Error('the formatter did not arrive')))

    await expect(loadCatalog('es', loaders)).rejects.toThrow('the formatter did not arrive')
  })

  it('is asked for once and, once it is in, answers the messages that need it', async () => {
    resetCatalogs()
    rememberFormatter(null)
    let asks = 0
    formatterAskIs(() => {
      asks += 1
      return Promise.reject(new Error('the formatter did not arrive'))
    })
    await expect(loadCatalog('en', loaders)).rejects.toThrow('the formatter did not arrive')
    expect(asks).toBe(1)

    rememberFormatter(formatMessage)
    await loadCatalog('en', loaders)
    await loadCatalog('es', loaders)
    expect(asks).toBe(1)
    expect(translate('en', 'palette.addGeneric', { name: 'cache' })).toBe('Add a cache')
    expect(translate('es', 'palette.addGeneric', { name: 'cache' })).toBe('Añadir un cache')
  })
})
