import type { DependencyList, EffectCallback, ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hookSlots } from '../testing/hookSlots.ts'
import { HooksBlock, LinkSettingsBody } from './LinkSettings.tsx'

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial),
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
    useCallback: <T extends (...args: never[]) => unknown>(callback: T, deps: DependencyList) =>
      active ? active.memo(callback, deps) : react.useCallback(callback, deps),
    useEffect: (effect: EffectCallback, deps?: DependencyList) => {
      if (active) active.effect(effect, deps)
      else react.useEffect(effect, deps)
    },
  }
})
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

/*
 * The settings of one link show only what that link supports: a team link carries its link field, an
 * anonymous one does not — the key that opens it lives on the browser that made it, and handing out a
 * link without its key is worse than handing out none.
 */

describe('the settings of one link', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('offers to copy a team link without exposing the URL when ownership is unknown', () => {
    vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
    const html = renderToStaticMarkup(<LinkSettingsBody row={{ id: 'abcdefghijklmnop', mode: 'team', title: 'Orders', expiresAt: '2027-03-01T00:00:00.000Z' }} onClose={() => undefined} />)

    expect(html).not.toContain('settings-link')
    expect(html).toContain('Done')
    expect(html).toContain('Copy link')
    expect(html).not.toContain('Stop sharing')
  })

  it('shows no link and no copy for an anonymous one: the key is not here to give', () => {
    vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
    const html = renderToStaticMarkup(<LinkSettingsBody row={{ id: 'bbcdefghijklmnop', mode: 'link', title: 'Old checkout', expiresAt: '2027-04-01T00:00:00.000Z' }} onClose={() => undefined} />)

    expect(html).not.toContain('The link')
    expect(html).not.toContain('Copy link')
    expect(html).toContain('Stop sharing')
  })

  // Stopping an anonymous link takes this browser's note of it away too, so the sheet can neither
  // say the link still stands nor offer to bring it back where it was stopped. The wiring is read
  // from the source, as the wiring-only facts are.
  it('takes the local record of an anonymous link away when it is stopped', () => {
    const [records] = Object.values(import.meta.glob<string>('../io/shareRecords.ts', { eager: true, query: '?raw', import: 'default' }))
    const [settings] = Object.values(import.meta.glob<string>('./LinkSettings.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(records).toMatch(/export function forgetShareOfShare\(/)
    expect(settings).toMatch(/forgetShareOfShare\(row\.id\)/)
  })

  it('follows the sheets that may change what the line says', () => {
    // The line's inputs are gathered in the where-it-lives hook, which the bar reads it from.
    const [line] = Object.values(import.meta.glob<string>('./whereItLives.ts', { eager: true, query: '?raw', import: 'default' }))
    const [versionbar] = Object.values(import.meta.glob<string>('./VersionBar.tsx', { eager: true, query: '?raw', import: 'default' }))

    // The line under the name reads the links book again when Publish, the settings or the Library
    // have closed — each of them may have moved what it says.
    expect(line).toMatch(/void publishing[\s\S]{0,80}void settingsFor/)
    expect(versionbar).toMatch(/linkSettings/)
  })
})

it('keeps saved channels visible while named access pauses adding and testing', () => {
  const hooks = { adding: false, trouble: null, url: '', list: [{ host: 'hooks.slack.com', n: 1, last4: 'abcd', disabled: false, failures: 0 }] }
  const html = renderToStaticMarkup(<HooksBlock paused hooks={hooks} onUrl={vi.fn()} onAdd={vi.fn()} onTest={vi.fn()} onRemove={vi.fn()} />)
  expect(html).toContain('Channels are paused')
  expect(html).toContain('publish announcements only, not personal review requests')
  expect(html).toContain('grant no diagram access')
  expect(html).toContain('hooks.slack.com')
  expect(html).toContain('Remove')
  expect(html).not.toMatch(/Incoming webhook|Send a test|Setup and what gets sent/)
})

it('names Slack, Teams Workflows, Google Chat and Logic Apps with announcement-only guidance', () => {
  const hooks = { adding: false, trouble: null, url: '', list: [{ host: 'hooks.slack.com', n: 1, last4: 'abcd', disabled: false, failures: 0 }] }
  const html = renderToStaticMarkup(<HooksBlock hooks={hooks} onUrl={vi.fn()} onAdd={vi.fn()} onTest={vi.fn()} onRemove={vi.fn()} />)
  expect(html).toContain('Slack')
  expect(html).toContain('Microsoft Teams Workflows')
  expect(html).toContain('Google Chat')
  expect(html).toContain('Azure Logic Apps')
  expect(html).toContain('publisher email, optional note')
  expect(html).toContain('never the diagram body')
  expect(html).toContain('Announcements are not personal review requests and grant no diagram access.')
  expect(html).toContain('aria-describedby="settings-hook-help"')
  expect(html).toContain('type="url"')
  expect(html).toContain('autoComplete="off"')
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('aria-controls="settings-hook-guide"')
  expect(html).toContain('Setup and what gets sent')
})

it('states Teams Workflows limitations accurately and avoids retired URLs or HTTP trivia when expanded', () => {
  const slots = hookSlots()
  const hooks = { adding: false, trouble: null, url: '', list: [{ host: 'hooks.slack.com', n: 1, last4: 'abcd', disabled: false, failures: 0 }] }
  const draw = () => {
    vi.mocked(jsxDEV).mockClear()
    function Block() {
      slots.reset()
      active = slots
      try {
        return HooksBlock({ hooks, onUrl: vi.fn(), onAdd: vi.fn(), onTest: vi.fn(), onRemove: vi.fn() })
      } finally {
        active = undefined
      }
    }
    const markup = renderToStaticMarkup(<Block />)
    slots.commit()
    return markup
  }
  try {
    expect(draw()).not.toContain('id="settings-hook-guide"')
    const toggle = vi.mocked(jsxDEV).mock.calls
      .filter(([tag]) => tag === 'button')
      .map(([, props]) => props as { children?: ReactNode; onClick: () => void })
      .find((props) => Array.isArray(props.children) && props.children.includes('Setup and what gets sent'))
    if (!toggle) throw new Error('Missing Setup and what gets sent button')
    toggle.onClick()
    const expanded = draw()
    expect(expanded).toContain('id="settings-hook-guide"')
    expect(expanded).toContain('aria-expanded="true"')
    expect(expanded).toContain('hooks.slack.com')
    expect(expanded).toContain('.logic.azure.com')
    expect(expanded).toContain('chat.googleapis.com')
    expect(expanded).toContain('not guaranteed to work')
    expect(expanded).toContain('copy and share the diagram link instead')
    expect(expanded).toContain('publisher email, optional note')
    expect(expanded).toContain('not the first publish')
    expect(expanded).toContain('Test from Sruja. Updates to &lt;title&gt; will be told here.')
    expect(expanded).not.toMatch(/legacy|webhook\.office\.com|2xx|redirect|timeout|default port|switched off/i)
  } finally {
    slots.dispose()
  }
})
