import type { ReactElement, ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { allowBrowserReview, askBrowserReview, browserReviewActive, browserReviewAsked, stopBrowserReview, withdrawBrowserReviewAsk } from './browserReview.ts'

// The stores of the browser review are read as they are now, the way the browser reads them, not as a server does.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read() }
})
vi.mock('react/jsx-dev-runtime', { spy: true })
// The ask's sheet stands in at once, so the gate that opens it can be drawn the way a server draws a page.
vi.mock('./lazyPart.ts', async () => {
  const { BrowserReviewAskSheet } = await import('./BrowserReview.tsx')
  return { lazyPart: () => BrowserReviewAskSheet }
})

import { BrowserReview } from './BrowserReview.tsx'
import { BrowserReviewAsk, BrowserReviewStatus } from './BrowserReviewAsk.tsx'

type Control = {
  type?: string
  role?: string
  'aria-label'?: string
  children?: ReactNode
  onClick?: () => void
  onKeyDown?: (event: { key: string; preventDefault: () => void; stopPropagation: () => void; currentTarget: null }) => void
}

const registerTool = vi.fn(async (_tool: unknown, _options: { signal: AbortSignal }) => {})
const confirm = vi.fn()
/** The page as far as the browser review reads it: told when it unloads, asked where the focus is, holding the browser's tools. */
const page = Object.assign(new EventTarget(), { confirm })
const document = { querySelector: () => null, modelContext: { registerTool } }

const mine = () => model([node('api', 'service'), node('db', 'database')], [edge('api', 'db')])

const draw = (element: ReactElement) => {
  vi.mocked(jsxDEV).mockClear()
  return renderToStaticMarkup(element)
}
const controls = (tag: string): Control[] => vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => (type === tag ? [props as Control] : []))
const words = (children: ReactNode): string => {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(words).join('')
  if (children && typeof children === 'object' && 'props' in children) return words((children.props as Control).children)
  return ''
}
/** A button of the last drawing, by its text (the row carries its hint under its label) or its name for people who cannot see it. */
function button(name: string | RegExp): Control {
  const said = (control: Control) => control['aria-label'] ?? (control.children === undefined ? '' : words(control.children))
  const found = controls('button').find(control => (typeof name === 'string' ? said(control) === name : name.test(said(control))))
  if (!found) throw new Error(`Missing button: ${name}`)
  return found
}
/** What the keys do in the card of the last drawing. Escape closes it only from there. */
function key(key: string) {
  const card = controls('div').find(control => control.role === 'dialog')
  if (!card?.onKeyDown) throw new Error('Missing dialog card')
  const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn(), currentTarget: null }
  card.onKeyDown(event)
  return event
}
const toastText = () => useUi.getState().toasts.map(toast => toast.message).join(' ')
/** Long enough for the tools' code to be fetched and registered, or refused. */
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', document)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ toasts: [], morePage: 'main' })
  useDiagram.getState().openReady(mine())
  useDiagrams.setState({ id: 'original' })
})

afterEach(() => {
  stopBrowserReview()
  withdrawBrowserReviewAsk()
  vi.unstubAllGlobals()
})

describe('the ask before browser agents may read the diagram', () => {
  it('opens from the row instead of a browser confirm box, and closes the More sheet', () => {
    expect(draw(<BrowserReview />)).toContain('Allow browser agent review…')

    button(/^Allow browser agent review/).onClick!()

    expect(browserReviewAsked()).toBe(true)
    expect(useUi.getState().morePage).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('says what is read, that it may be sensitive, what is never done, and when and how access ends', () => {
    askBrowserReview()

    const said = draw(<BrowserReviewAsk />)
    const text = said.replace(/<[^>]+>/g, ' ')

    expect(said).toContain('role="dialog"')
    expect(said).toContain('aria-modal="true"')
    expect(said).toContain('aria-label="Allow browser agent review?"')
    for (const phrase of [
      'this diagram', 'blocks', 'connections', 'IDs', 'names', 'labels', 'review questions', 'blockers', 'policy details',
      'owners', 'evidence requirements', 'without applying or saving', 'sensitive', 'edit', 'switch diagrams', 'reload', 'Stop browser agent review',
    ]) {
      expect(text).toContain(phrase)
    }
    // Cancel takes the focus first, so a stray Enter shares nothing.
    expect(said).toMatch(/data-first[^>]*>\s*Cancel/)
    expect(button('Allow for this diagram')).toBeDefined()
    // The ask alone shares nothing.
    expect(registerTool).not.toHaveBeenCalled()
  })

  it('is on the page only while it is asked', () => {
    expect(draw(<BrowserReviewAsk />)).toBe('')

    askBrowserReview()

    expect(draw(<BrowserReviewAsk />)).toContain('role="dialog"')
  })

  it('keeps a visible stop control for the lifetime of a grant', async () => {
    expect(draw(<BrowserReviewStatus />)).toBe('')
    askBrowserReview()
    expect(draw(<BrowserReviewStatus />)).toBe('')
    await allowBrowserReview()
    draw(<BrowserReviewStatus />)
    button('Agent can read this · Stop').onClick!()
    expect(browserReviewActive()).toBe(false)
    expect(draw(<BrowserReviewStatus />)).toBe('')
  })

  it('shares the diagram only after Allow, as read-only tools, and the row then says Stop', async () => {
    askBrowserReview()
    draw(<BrowserReviewAsk />)

    button('Allow for this diagram').onClick!()
    await vi.waitFor(() => expect(registerTool).toHaveBeenCalledTimes(2))

    expect(registerTool.mock.calls.map(([tool]) => (tool as { name: string }).name)).toEqual(['review_open', 'review_preview'])
    expect(registerTool.mock.calls.every(([tool]) => (tool as { annotations: { readOnlyHint: boolean } }).annotations.readOnlyHint)).toBe(true)
    expect(browserReviewAsked()).toBe(false)
    expect(browserReviewActive()).toBe(true)
    expect(toastText()).toBe('')
    expect(draw(<BrowserReview />)).toContain('Stop browser agent review')
  })
})

describe('nothing shared without a yes for what is on screen', () => {
  it('shares nothing from Cancel, Escape, the Close button, or an Allow kept from a closed ask', async () => {
    askBrowserReview()
    draw(<BrowserReviewAsk />)
    button('Cancel').onClick!()
    expect(browserReviewAsked()).toBe(false)

    askBrowserReview()
    draw(<BrowserReviewAsk />)
    const escape = key('Escape')
    expect(escape.preventDefault).toHaveBeenCalled()
    expect(escape.stopPropagation).toHaveBeenCalled()
    expect(browserReviewAsked()).toBe(false)

    askBrowserReview()
    draw(<BrowserReviewAsk />)
    button('Close').onClick!()
    expect(browserReviewAsked()).toBe(false)

    // The button of an ask that is gone: pressed late, it still shares nothing.
    askBrowserReview()
    draw(<BrowserReviewAsk />)
    const allowOfClosedAsk = button('Allow for this diagram').onClick!
    withdrawBrowserReviewAsk()
    allowOfClosedAsk()
    await settled()

    expect(registerTool).not.toHaveBeenCalled()
    expect(browserReviewActive()).toBe(false)
    expect(toastText()).toBe('')
  })

  it.each(['edited', 'changed'] as const)('shares nothing when the diagram was %s while the ask was open, and says so', async how => {
    askBrowserReview()
    if (how === 'edited') useDiagram.getState().updateBlock('api', { notes: 'Edited while the ask was open' })
    else useDiagrams.setState({ id: 'another' })
    draw(<BrowserReviewAsk />)

    button('Allow for this diagram').onClick!()
    await settled()

    expect(registerTool).not.toHaveBeenCalled()
    expect(browserReviewActive()).toBe(false)
    expect(browserReviewAsked()).toBe(false)
    expect(toastText()).toContain('nothing was shared')
    // What was typed meanwhile is not repeated back.
    expect(toastText()).not.toContain('Edited while the ask was open')
  })

  it('ends the ask when the page unloads, so a page brought back shares nothing from it', async () => {
    askBrowserReview()
    draw(<BrowserReviewAsk />)
    const allowBeforeUnload = button('Allow for this diagram').onClick!

    page.dispatchEvent(new Event('pagehide'))

    expect(browserReviewAsked()).toBe(false)
    allowBeforeUnload()
    await settled()
    expect(registerTool).not.toHaveBeenCalled()
    expect(browserReviewActive()).toBe(false)
  })

  it('keeps the open ask for the diagram it was opened for, whatever is done under it', async () => {
    askBrowserReview()
    useDiagram.getState().updateBlock('api', { notes: 'Typed under the open ask' })

    // Not a new ask for what is on screen now: the Allow of the open one is still for the diagram it was opened for.
    askBrowserReview()
    draw(<BrowserReviewAsk />)
    button('Allow for this diagram').onClick!()
    await settled()

    expect(registerTool).not.toHaveBeenCalled()
    expect(browserReviewActive()).toBe(false)
  })
})

describe('the access once allowed', () => {
  /** Allows the diagram on screen now, and returns the signal the tools were registered with. */
  const allow = async () => {
    askBrowserReview()
    expect(await allowBrowserReview()).toBe('allowed')
    await vi.waitFor(() => expect(registerTool).toHaveBeenCalledTimes(2))
    const signal = registerTool.mock.calls.at(-1)![1].signal
    registerTool.mockClear()
    return signal
  }

  it('ends on an edit, another diagram, a reload and Stop', async () => {
    const edited = await allow()
    useDiagram.getState().updateBlock('api', { notes: 'Edited after allowing' })
    expect(edited.aborted).toBe(true)
    expect(browserReviewActive()).toBe(false)

    const left = await allow()
    useDiagrams.setState({ id: 'another' })
    expect(left.aborted).toBe(true)
    useDiagrams.setState({ id: 'original' })

    const reloaded = await allow()
    page.dispatchEvent(new Event('pagehide'))
    expect(reloaded.aborted).toBe(true)
    expect(browserReviewActive()).toBe(false)

    const stopped = await allow()
    draw(<BrowserReview />)
    button(/^Stop browser agent review/).onClick!()
    expect(stopped.aborted).toBe(true)
    expect(browserReviewActive()).toBe(false)
    expect(draw(<BrowserReview />)).toContain('Allow browser agent review…')
  })

  it('returns no grant when stopped during startup', async () => {
    askBrowserReview()
    const starting = allowBrowserReview()
    stopBrowserReview()
    expect(await starting).toBeNull()
    expect(registerTool).not.toHaveBeenCalled()
  })

  it('reports registration errors to the caller', async () => {
    registerTool.mockRejectedValueOnce(new Error('refused'))
    askBrowserReview()
    expect(await allowBrowserReview()).toBe('unavailable')
  })

  it('says so and stays off when the tools cannot start', async () => {
    registerTool.mockRejectedValueOnce(new Error('refused'))
    askBrowserReview()

    draw(<BrowserReviewAsk />)
    button('Allow for this diagram').onClick!()
    await vi.waitFor(() => expect(toastText()).toContain('could not start'))

    expect(browserReviewActive()).toBe(false)
    expect(registerTool.mock.calls[0]![1].signal.aborted).toBe(true)
  })
})
