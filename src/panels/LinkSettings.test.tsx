import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setTeamLinkRecord } from '../state/teamLinks.ts'
import { LinkSettings } from './LinkSettings.tsx'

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

  it('shows a team link and its copy, and asks before stopping it', () => {
    vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
    const html = renderToStaticMarkup(<LinkSettings row={{ id: 'abcdefghijklmnop', mode: 'team', title: 'Orders', expiresAt: '2027-03-01T00:00:00.000Z' }} onClose={() => undefined} />)

    expect(html).toContain('The link')
    expect(html).toContain('Copy link')
    expect(html).toContain('Stop sharing')
  })

  it('takes the title and the lifetime from the record where the sheet opens', () => {
    const entries = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
    })
    setTeamLinkRecord('abcdefghijklmnop', { version: 4, note: '', summary: '', diagramJson: '{}', publishedAt: '2026-12-15T00:00:00.000Z', title: 'Orders from the sky', days: 30 })
    vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
    const html = renderToStaticMarkup(<LinkSettings row={{ id: 'abcdefghijklmnop', mode: 'team', title: 'Orders', expiresAt: '2027-03-01T00:00:00.000Z' }} onClose={() => undefined} />)

    expect(html).toContain('value="Orders from the sky"')
    expect(html).toContain('<option value="30" selected')
  })

  it('shows no link and no copy for an anonymous one: the key is not here to give', () => {
    vi.stubGlobal('window', { location: { href: 'https://sruja.test/' } })
    const html = renderToStaticMarkup(<LinkSettings row={{ id: 'bbcdefghijklmnop', mode: 'link', title: 'Old checkout', expiresAt: '2027-04-01T00:00:00.000Z' }} onClose={() => undefined} />)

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
