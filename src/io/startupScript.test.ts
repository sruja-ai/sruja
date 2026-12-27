import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetCatalogs } from '../i18n/catalog.ts'
import { installCatalog } from '../i18n/catalog.ts'
import { enMessages } from '../i18n/messages.en.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { StartupFailed } from '../panels/StartupFailed.tsx'
import { useLocale } from '../i18n/localeStore.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

// The page itself, as text. Read at build time, so this test needs nothing from the file system.
const page: string = (import.meta.glob<string>(['../../index.html'], { eager: true, query: '?raw', import: 'default' })['../../index.html'] ??= '')

type Handler = () => void

/** The markup a component draws, as words, the way the other panels are read. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

describe('the page before the app has started', () => {
  /** The one script of the page's head that is the page's own: inline, so it is fetched with the page. */
  const watch = () => /<script>([\s\S]*?)<\/script>/i.exec(page)?.[1] ?? ''
  /** How the message opens in the page: the element the watch shows. */
  const opening = /<div\b[^>]*\bid="startup-failed"[^>]*>/.exec(page)?.[0]

  /** A stand-in for the page while its first file is on its way: the message waiting in the body, and nothing of the app. */
  function loadingPage(options: { search?: string; stored?: string; storageThrows?: boolean } = {}) {
    const reloads = { count: 0 }
    const pressed: Handler[] = []
    const button = { focused: false, addEventListener: (_type: string, handler: Handler) => void pressed.push(handler), focus: () => void (button.focused = true) }
    const failed = { hidden: true, getElementsByTagName: (tag: string) => (tag === 'button' ? [button] : []) }
    const loading = { hidden: false }
    const documentElement = { lang: 'en' }
    const storage = options.storageThrows
      ? { getItem: (): string | null => { throw new Error('storage blocked') } }
      : options.stored === undefined
        ? undefined
        : { getItem: () => options.stored ?? null }
    const standIn = {
      button,
      failed,
      loading,
      documentElement,
      pressed,
      reloads,
      /** Whether the body has been read in. Before it is, the message is not on the page yet. */
      parsed: false,
      /** Whether the first render of the app has cleared the page of the message. */
      cleared: false,
      window: Object.assign(new EventTarget(), {
        location: { reload: () => void (reloads.count += 1), search: options.search ?? '', origin: 'http://localhost:5173' },
        ...(storage ? { localStorage: storage } : {}),
      }),
      document: Object.assign(new EventTarget(), {
        documentElement,
        getElementById: (id: string) => {
          if (standIn.cleared) return null
          if (id === 'startup-failed') return standIn.parsed ? failed : null
          if (id === 'startup-loading') return standIn.parsed ? loading : null
          return null
        },
      }),
    }
    const run = new Function('window', 'document', watch()) as (window: unknown, document: unknown) => void
    run(standIn.window, standIn.document)
    return standIn
  }

  /** What a browser reports when an element could not be loaded: an error event whose target is that element. */
  function failureOf(standIn: ReturnType<typeof loadingPage>, target: unknown) {
    const event = new Event('error')
    Object.defineProperty(event, 'target', { value: target })
    standIn.window.dispatchEvent(event)
  }

  const scriptElement = { tagName: 'SCRIPT' }

  it('watches from the head, before the script of the app, and runs with nothing of the app', () => {
    expect(watch()).not.toBe('')
    const at = page.indexOf(watch())
    expect(at).toBeLessThan(page.indexOf('<script type="module"'))
    expect(at).toBeLessThan(page.indexOf('</head>'))
    // Only the page's own window and document are there: a script the app loads is not.
    expect(() => loadingPage()).not.toThrow()
  })

  it('shows the message when a script of the page does not arrive, and puts the focus on Reload', () => {
    const standIn = loadingPage()
    standIn.parsed = true

    failureOf(standIn, scriptElement)

    expect(standIn.failed.hidden).toBe(false)
    expect(standIn.button.focused).toBe(true)
  })

  it('reloads the page when Reload is pressed', () => {
    const standIn = loadingPage()
    standIn.parsed = true
    failureOf(standIn, scriptElement)

    standIn.pressed.forEach((press) => press())

    expect(standIn.reloads.count).toBe(1)
  })

  it('shows nothing while the files are on their way: it waits for a reported failure and for no clock', () => {
    vi.useFakeTimers()
    try {
      const standIn = loadingPage()
      standIn.parsed = true

      vi.advanceTimersByTime(60_000)

      expect(standIn.failed.hidden).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the message hidden when another kind of file does not arrive, or when the failure is not the failure of a file', () => {
    const standIn = loadingPage()
    standIn.parsed = true

    for (const target of [{ tagName: 'LINK' }, { tagName: 'IMG' }, standIn.window, null, undefined]) failureOf(standIn, target)

    expect(standIn.failed.hidden).toBe(true)
  })

  it('keeps the message hidden for a script of another site, and shows it for a file of this site by an absolute address', () => {
    const standIn = loadingPage()
    standIn.parsed = true

    const named = (src: string) => ({ tagName: 'SCRIPT', getAttribute: (name: string) => (name === 'src' ? src : null) })
    failureOf(standIn, named('https://cloud.umami.is/script.js'))
    expect(standIn.failed.hidden).toBe(true)

    failureOf(standIn, named('http://localhost:5173/assets/index-abc.js'))
    expect(standIn.failed.hidden).toBe(false)
  })

  it('waits for the body when the failure comes in before the message is read', () => {
    const standIn = loadingPage()

    failureOf(standIn, scriptElement)
    expect(standIn.failed.hidden).toBe(true)

    standIn.parsed = true
    standIn.document.dispatchEvent(new Event('DOMContentLoaded'))

    expect(standIn.failed.hidden).toBe(false)
  })

  it('shows once, however many files fail', () => {
    const standIn = loadingPage()
    standIn.parsed = true
    failureOf(standIn, scriptElement)
    failureOf(standIn, scriptElement)

    standIn.pressed.forEach((press) => press())

    expect(standIn.failed.hidden).toBe(false)
    expect(standIn.reloads.count).toBe(1)
  })

  it('steps aside once the app has started and cleared the page of the message', () => {
    const standIn = loadingPage()
    standIn.parsed = true
    standIn.cleared = true

    expect(() => failureOf(standIn, scriptElement)).not.toThrow()
    expect(standIn.failed.hidden).toBe(true)
    expect(standIn.pressed).toEqual([])
  })

  it('shows the message and hides the loading line when the app reports a failed catalog load', () => {
    const standIn = loadingPage()
    standIn.parsed = true

    standIn.window.dispatchEvent(new Event('noop'))
    const reveal = (standIn.window as unknown as { __srujaStartupFailed: () => void }).__srujaStartupFailed
    reveal()

    expect(standIn.failed.hidden).toBe(false)
    expect(standIn.loading.hidden).toBe(true)
    expect(standIn.button.focused).toBe(true)
    standIn.pressed.forEach((press) => press())
    expect(standIn.reloads.count).toBe(1)
  })

  it('selects the static shell language with the same precedence as the app, without trusting storage', () => {
    expect(loadingPage({ search: '?lang=es', stored: JSON.stringify({ prefs: { locale: 'en' } }) }).documentElement.lang).toBe('es')
    expect(loadingPage({ search: '?lang=fr', stored: JSON.stringify({ prefs: { locale: 'es' } }) }).documentElement.lang).toBe('es')
    expect(loadingPage({ stored: JSON.stringify({ prefs: { locale: 'es' } }) }).documentElement.lang).toBe('es')
    expect(loadingPage({ stored: '{not json' }).documentElement.lang).toBe('en')
    expect(loadingPage({ stored: JSON.stringify({ prefs: { locale: 'fr' } }) }).documentElement.lang).toBe('en')
    expect(loadingPage({ storageThrows: true }).documentElement.lang).toBe('en')
    expect(loadingPage({ search: '?lang=es' }).documentElement.lang).toBe('es')
  })

  it('keeps the message waiting inside the root, hidden, for the first render of the app to clear', () => {
    const root = page.indexOf('<div id="root">')
    const loading = page.indexOf('id="startup-loading"')

    expect(root).toBeGreaterThan(-1)
    expect(loading).toBeGreaterThan(root)
    expect(opening).toBeDefined()
    const at = page.indexOf(opening ?? '')
    expect(at).toBeGreaterThan(root)
    expect(at).toBeGreaterThan(loading)
    expect(opening).toContain('role="alert"')
    expect(opening).toMatch(/\bhidden\b/)
  })

  it('shows the localized loading line in the static shell while the catalog loads', () => {
    const start = page.indexOf('id="startup-loading"')
    const loading = page.slice(page.indexOf('>', start) + 1, page.indexOf('<div id="startup-failed"'))
    const message = (lang: 'en' | 'es') => {
      const other = lang === 'en' ? 'es' : 'en'
      return words(
        loading
          .replace(new RegExp(`<span[^>]*class="i18n-${other}"[^>]*>[\\s\\S]*?</span>`, 'g'), ' ')
          .replace(/<[^>]+>/g, ' '),
      )
    }

    expect(message('en')).toBe(enMessages['startup.loading.shell'])
    expect(message('es')).toBe(esMessages['startup.loading.shell'])
  })

  it('hides the message by its own style and has a dark one, so it reads without the sheets of the app', () => {
    const own = page.slice(page.indexOf('<style>'), page.indexOf('</style>'))

    expect(own).toMatch(/#startup-failed\[hidden\]\s*\{\s*display:\s*none/)
    expect(own).toMatch(/@media \(prefers-color-scheme: dark\)/)
  })

  it('says what the app says in English and Spanish when a part of it could not be loaded after it started', () => {
    const from = (opening?.length ?? 0) + page.indexOf(opening ?? '')
    const until = page.indexOf('</button>', from) + '</button>'.length
    const card = page.slice(from, until)
    const staticWords = (lang: 'en' | 'es') => {
      const other = lang === 'en' ? 'es' : 'en'
      const only = card.replace(new RegExp(`<span[^>]*class="i18n-${other}"[^>]*>[\\s\\S]*?</span>`, 'g'), ' ')
      return words(only)
    }
    const appWords = () => words(renderToStaticMarkup(createElement(StartupFailed, { savesKeptChanging: false })))

    expect(staticWords('en')).toBe(appWords())
    expect(staticWords('en')).toContain('could not finish loading')
    expect(staticWords('en')).toContain('still here')

    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    try {
      expect(staticWords('es')).toBe(appWords())
      expect(staticWords('es')).toContain('no pudo terminar de cargar')
      expect(staticWords('es')).toContain('siguen aquí')
    } finally {
      resetCatalogs()
      installCatalog('en', enMessages)
      useLocale.setState({ locale: 'en' })
    }
  })
})

afterEach(() => {
  resetCatalogs()
  installCatalog('en', enMessages)
  useLocale.setState({ locale: 'en' })
})
