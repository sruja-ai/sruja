import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { StartupFailed } from '../panels/StartupFailed.tsx'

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
  function loadingPage() {
    const reloads = { count: 0 }
    const pressed: Handler[] = []
    const button = { focused: false, addEventListener: (_type: string, handler: Handler) => void pressed.push(handler), focus: () => void (button.focused = true) }
    const failed = { hidden: true, getElementsByTagName: (tag: string) => (tag === 'button' ? [button] : []) }
    const standIn = {
      button,
      failed,
      pressed,
      reloads,
      /** Whether the body has been read in. Before it is, the message is not on the page yet. */
      parsed: false,
      /** Whether the first render of the app has cleared the page of the message. */
      cleared: false,
      window: Object.assign(new EventTarget(), { location: { reload: () => void (reloads.count += 1) } }),
      document: Object.assign(new EventTarget(), {
        getElementById: (id: string) => (id === 'startup-failed' && standIn.parsed && !standIn.cleared ? failed : null),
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

  it('keeps the message waiting inside the root, hidden, for the first render of the app to clear', () => {
    const root = page.indexOf('<div id="root">')

    expect(root).toBeGreaterThan(-1)
    expect(opening).toBeDefined()
    const at = page.indexOf(opening ?? '')
    expect(at).toBeGreaterThan(root)
    // Nothing closes the root between the two: the message stands in it.
    expect(page.slice(root, at)).not.toContain('</div>')
    expect(opening).toContain('role="alert"')
    expect(opening).toMatch(/\bhidden\b/)
  })

  it('hides the message by its own style and has a dark one, so it reads without the sheets of the app', () => {
    const own = page.slice(page.indexOf('<style>'), page.indexOf('</style>'))

    expect(own).toMatch(/#startup-failed\[hidden\]\s*\{\s*display:\s*none/)
    expect(own).toMatch(/@media \(prefers-color-scheme: dark\)/)
  })

  it('says what the app says when a part of it could not be loaded after it started', () => {
    const from = (opening?.length ?? 0) + page.indexOf(opening ?? '')
    const message = words(page.slice(from, page.indexOf('</div>', from)))

    expect(message).toBe(words(renderToStaticMarkup(StartupFailed({ savesKeptChanging: false }))))
    expect(message).toContain('could not finish loading')
    expect(message).toContain('still here')
  })
})
